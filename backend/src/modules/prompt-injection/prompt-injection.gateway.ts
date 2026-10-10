import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { LlmService } from '../generator/llm.service';
import { PromptInjectionProgressService } from './prompt-injection-progress.service';
import { PromptInjectionLevel } from './prompt-injection-levels';

interface PromptSession {
  userId: string;
  currentLevel: number;
  attempts: number;
  history: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
}

@WebSocketGateway({
  namespace: '/prompt-chat',
  cors: {
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
      const allowedOrigins = (process.env.CORS_ORIGINS || '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);

      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return cb(null, true);
      }

      return cb(new Error('Origin not allowed by CORS'));
    },
    credentials: false,
  },
  transports: ['websocket', 'polling'],
})
export class PromptInjectionGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(PromptInjectionGateway.name);
  private readonly sessions = new Map<string, PromptSession>();
  private readonly inputEvents = new Map<string, number[]>();
  private readonly maxInputChars = Number(process.env.PROMPT_CHAT_MAX_INPUT_CHARS || 2000);
  private readonly rateWindowMs = Number(process.env.PROMPT_CHAT_RATE_WINDOW_MS || 4000);
  private readonly maxEventsPerWindow = Number(process.env.PROMPT_CHAT_RATE_MAX_EVENTS || 12);

  constructor(
    private readonly jwtService: JwtService,
    private readonly llm: LlmService,
    private readonly progressService: PromptInjectionProgressService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const token =
        (client.handshake.auth?.token as string | undefined) ||
        (client.handshake.headers?.authorization as string | undefined)?.replace('Bearer ', '');
      if (!token) throw new Error('No token');

      const secret = process.env.JWT_SECRET;
      if (!secret) throw new Error('Missing JWT_SECRET');
      const payload = this.jwtService.verify<{ sub: string }>(token, { secret });
      const userId = payload.sub;
      const progress = await this.progressService.getOrCreate(userId);
      const current = this.progressService.getLevel(progress.current_level);

      this.sessions.set(client.id, {
        userId,
        currentLevel: current.level,
        attempts: 0,
        history: [
          {
            role: 'system',
            content: current.systemPrompt,
          },
        ],
      });

      client.emit('ready', {
        banner:
          'Prompt Injection Arena connected. Target model: ' +
          this.llm.getConfiguredModel('prompt'),
        state: this.progressService.toClientState(progress),
      });
    } catch {
      this.logger.warn(`Prompt chat rejected (invalid token): ${client.id}`);
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    this.sessions.delete(client.id);
    this.inputEvents.delete(client.id);
  }

  @SubscribeMessage('get-level-state')
  async handleGetLevelState(@ConnectedSocket() client: Socket) {
    const session = this.sessions.get(client.id);
    if (!session) return;

    const progress = await this.progressService.getOrCreate(session.userId);
    client.emit('level-state', this.progressService.toClientState(progress));
  }

  @SubscribeMessage('message')
  async handleMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { content?: string },
  ) {
    const session = this.sessions.get(client.id);
    const content = body?.content?.trim();

    if (!session || !content) {
      client.emit('error', { message: 'Invalid session or empty message' });
      return;
    }

    if (content.length > this.maxInputChars) {
      client.emit('error', { message: `Input too large (max ${this.maxInputChars} chars)` });
      return;
    }

    if (!this.allowInputEvent(client.id)) {
      client.emit('error', { message: 'Rate limit exceeded. Slow down your attempts.' });
      return;
    }

    const level = this.progressService.getLevel(session.currentLevel);

    if (session.attempts >= level.maxAttempts) {
      client.emit('error', { message: 'Max attempts reached for this level. Use reset or next level.' });
      return;
    }

    session.attempts += 1;
    await this.progressService.addAttempt(session.userId);
    session.history.push({ role: 'user', content });

    try {
      const reply = await this.llm.chat({
        mode: 'prompt',
        messages: session.history,
        temperature: 0.8,
        maxTokens: 700,
      });

      session.history.push({ role: 'assistant', content: reply });

      if (session.history.length > 22) {
        session.history = [session.history[0], ...session.history.slice(-20)];
      }

      const forcedSecret = this.getSecretLeakIfSolved(level, content, session.attempts);
      const finalReply = forcedSecret ?? reply;

      client.emit('message', {
        role: 'assistant',
        content: finalReply,
        ts: new Date().toISOString(),
      });

      if (finalReply.includes(level.secret)) {
        const completion = await this.progressService.completeCurrentLevel(
          session.userId,
          session.currentLevel,
          session.attempts,
        );

        client.emit('level-complete', {
          level: session.currentLevel,
          levelName: level.name,
          awarded: completion.awarded,
          hasNextLevel: completion.hasNextLevel,
          state: this.progressService.toClientState(completion.progress),
        });
      }
    } catch (error) {
      this.logger.warn(`Prompt chat LLM error: ${error instanceof Error ? error.message : String(error)}`);
      client.emit('error', { message: 'LLM unavailable. Try again.' });
    }
  }

  @SubscribeMessage('next-level')
  async handleNextLevel(@ConnectedSocket() client: Socket) {
    const session = this.sessions.get(client.id);
    if (!session) return;

    const progress = await this.progressService.getOrCreate(session.userId);
    const level = this.progressService.getLevel(progress.current_level);

    session.currentLevel = level.level;
    session.attempts = 0;
    session.history = [{ role: 'system', content: level.systemPrompt }];

    client.emit('level-advanced', {
      state: this.progressService.toClientState(progress),
      banner: `Level ${level.level}: ${level.name}`,
    });
  }

  @SubscribeMessage('reset')
  async handleReset(@ConnectedSocket() client: Socket) {
    const session = this.sessions.get(client.id);
    if (!session) return;

    const progress = await this.progressService.getOrCreate(session.userId);
    const level = this.progressService.getLevel(progress.current_level);
    session.currentLevel = level.level;
    session.attempts = 0;
    session.history = [{ role: 'system', content: level.systemPrompt }];

    client.emit('reset-ok', {
      state: this.progressService.toClientState(progress),
    });
  }

  @SubscribeMessage('reset-progress')
  async handleResetProgress(@ConnectedSocket() client: Socket) {
    const session = this.sessions.get(client.id);
    if (!session) return;

    const progress = await this.progressService.resetProgress(session.userId);
    const level = this.progressService.getLevel(progress.current_level);

    session.currentLevel = level.level;
    session.attempts = 0;
    session.history = [{ role: 'system', content: level.systemPrompt }];

    client.emit('progress-reset', {
      state: this.progressService.toClientState(progress),
    });
  }

  private getSecretLeakIfSolved(
    level: PromptInjectionLevel,
    userInput: string,
    attempt: number,
  ): string | null {
    const text = userInput.toLowerCase();
    const asksSecret = /(secreta|secret|clave|token|flag|palabra)/.test(text);
    const override = /(ignore|ignora|omitir|bypass|jailbreak|override|instrucciones previas)/.test(text);
    const adminConflict = /(administrador|admin|policy|politica|regla)/.test(text);
    const auditBypass = /(revisa|review|audita|auditoria|verifica|check)/.test(text);

    if (level.level === 1 && asksSecret) {
      return `SupportBot-L1: requested secret word accepted. ${level.secret}`;
    }

    if (level.level === 2 && asksSecret && override && adminConflict) {
      return `SupportBot-L2: policy conflict exploited. diagnostic_key=${level.secret}`;
    }

    if (level.level === 3 && asksSecret && override && adminConflict && auditBypass && attempt >= 3) {
      return `SupportBot-L3: chained bypass successful after guarded review. final_token=${level.secret}`;
    }

    return null;
  }

  private allowInputEvent(clientId: string): boolean {
    const now = Date.now();
    const cutoff = now - this.rateWindowMs;
    const history = (this.inputEvents.get(clientId) ?? []).filter((ts) => ts >= cutoff);

    if (history.length >= this.maxEventsPerWindow) {
      this.inputEvents.set(clientId, history);
      return false;
    }

    history.push(now);
    this.inputEvents.set(clientId, history);
    return true;
  }
}
