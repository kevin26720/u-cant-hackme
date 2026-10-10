import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Logger } from '@nestjs/common';
import { StringDecoder } from 'string_decoder';
import Dockerode from 'dockerode';
import { LabInstance, LabStatus } from '../../domain/entities/lab-instance.entity';

interface Session {
  stream: NodeJS.ReadWriteStream;
  exec: Dockerode.Exec;
  containerId: string;
  decoder: StringDecoder;
}

@WebSocketGateway({
  namespace: '/terminal',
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
export class TerminalGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(TerminalGateway.name);
  private readonly sessions = new Map<string, Session>();
  private readonly inputEvents = new Map<string, number[]>();
  private readonly docker = (() => {
    const host = process.env.DOCKER_HOST;
    if (host && host.startsWith('tcp://')) {
      const parts = host.replace('tcp://', '').split(':');
      return new Dockerode({ host: parts[0], port: parseInt(parts[1] || '2375', 10) });
    }
    return new Dockerode({ socketPath: '/var/run/docker.sock' });
  })();
  private readonly maxInputBytes = Number(process.env.TERMINAL_MAX_INPUT_BYTES || 4096);
  private readonly rateWindowMs = Number(process.env.TERMINAL_RATE_WINDOW_MS || 2000);
  private readonly maxEventsPerWindow = Number(process.env.TERMINAL_RATE_MAX_EVENTS || 30);

  constructor(
    private readonly jwtService: JwtService,
    @InjectRepository(LabInstance)
    private readonly instanceRepo: Repository<LabInstance>,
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
      (client as any).userId = payload.sub;
      this.logger.log(`Terminal connected: ${client.id}`);
    } catch {
      this.logger.warn(`Terminal rejected (no/invalid token): ${client.id}`);
      client.disconnect();
    }
  }

  handleDisconnect(client: Socket) {
    const session = this.sessions.get(client.id);
    if (session) {
      try { (session.stream as any).end(); } catch {}
      this.sessions.delete(client.id);
    }
    this.inputEvents.delete(client.id);
    this.logger.log(`Terminal disconnected: ${client.id}`);
  }

  @SubscribeMessage('start')
  async handleStart(@ConnectedSocket() client: Socket) {
    const userId = (client as any).userId as string;
    const instance = await this.instanceRepo.findOne({
      where: { user_id: userId, status: LabStatus.RUNNING },
    });

    if (!instance) {
      client.emit('err', 'No running lab instance. Deploy a lab first.');
      return;
    }

    try {
      const resolved = await this.resolveTerminalContainer(instance);
      if (!resolved) {
        client.emit('err', 'No running terminal container found for this lab. Restart the lab instance.');
        return;
      }

      const { containerId: terminalContainerId, mode } = resolved;

      const container = this.docker.getContainer(terminalContainerId);

      const exec = await container.exec({
        AttachStdin: true,
        AttachStdout: true,
        AttachStderr: true,
        Tty: true,
        Cmd: [
          '/bin/sh',
          '-lc',
          'if command -v bash >/dev/null 2>&1; then touch ~/.hushlogin >/dev/null 2>&1 || true; export LANG=C.UTF-8; export LC_ALL=C.UTF-8; export TERM=xterm-256color; export HISTFILE=${HISTFILE:-/tmp/.bash_history}; export HISTSIZE=5000; export HISTFILESIZE=10000; export PS1="root@attacker:\\w# "; exec bash --noprofile --norc -i; else export LANG=C.UTF-8; export LC_ALL=C.UTF-8; export PS1="$ "; exec sh -i; fi',
        ],
      });

      const stream = await exec.start({ hijack: true, stdin: true });
      const decoder = new StringDecoder('utf8');

      this.sessions.set(client.id, {
        stream: stream as unknown as NodeJS.ReadWriteStream,
        exec,
        containerId: terminalContainerId,
        decoder,
      });

      (stream as any).on('data', (chunk: Buffer) => {
        const text = decoder.write(chunk);
        if (text.length > 0) {
          client.emit('data', text);
        }
      });

      (stream as any).on('end', () => {
        const flush = decoder.end();
        if (flush.length > 0) {
          client.emit('data', flush);
        }
        client.emit('close');
        this.sessions.delete(client.id);
      });

      (stream as any).on('error', (err: Error) => {
        client.emit('err', err.message);
      });

      client.emit('ready', {
        mode,
        targetIp: instance.vpn_ip || undefined,
      });
      // Kick the shell once so users immediately get a prompt/banner output.
      try {
        (stream as any).write('\r');
      } catch {}

      // Best-effort bootstrap so web terminal is functional across heterogeneous lab images.
      // Run it in a detached exec to avoid polluting the interactive terminal output.
      this.bootstrapTerminalToolsInBackground(terminalContainerId);
      this.logger.log(`Shell started for ${client.id} in container ${terminalContainerId.slice(0, 12)}`);
    } catch (err: any) {
      this.logger.error(`Shell start failed: ${err?.message}`);
      client.emit('err', err?.message ?? 'Failed to start shell');
    }
  }

  private async resolveTerminalContainer(
    instance: LabInstance,
  ): Promise<{ containerId: string; mode: 'attacker' | 'target' } | null> {
    const attackerId = instance.attacker_container_id?.trim();

    if (attackerId) {
      const attackerRunning = await this.isContainerRunning(attackerId);
      if (attackerRunning) {
        return { containerId: attackerId, mode: 'attacker' };
      }

      this.logger.warn(
        `Attacker container ${attackerId.slice(0, 12)} is not running; falling back to target container ${instance.container_id.slice(0, 12)}`,
      );
    }

    const targetRunning = await this.isContainerRunning(instance.container_id);
    if (targetRunning) {
      return { containerId: instance.container_id, mode: 'target' };
    }

    return null;
  }

  private async isContainerRunning(containerId: string): Promise<boolean> {
    try {
      const container = this.docker.getContainer(containerId);
      const info = await container.inspect();
      return Boolean(info?.State?.Running);
    } catch {
      return false;
    }
  }

  @SubscribeMessage('data')
  handleData(@ConnectedSocket() client: Socket, @MessageBody() input: string) {
    const session = this.sessions.get(client.id);
    if (!session) return;

    if (typeof input !== 'string' || input.length === 0) {
      client.emit('err', 'Invalid terminal input');
      return;
    }

    if (Buffer.byteLength(input, 'utf8') > this.maxInputBytes) {
      client.emit('err', `Input too large (max ${this.maxInputBytes} bytes)`);
      return;
    }

    if (!this.allowInputEvent(client.id)) {
      client.emit('err', 'Rate limit exceeded for terminal input');
      return;
    }

    try {
      (session.stream as any).write(input);
    } catch {
      client.emit('err', 'Failed to write to terminal stream');
    }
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

  @SubscribeMessage('resize')
  async handleResize(
    @ConnectedSocket() client: Socket,
    @MessageBody() size: { cols: number; rows: number },
  ) {
    const session = this.sessions.get(client.id);
    if (!session) return;
    try {
      await session.exec.resize({ w: size.cols, h: size.rows });
    } catch {}
  }

  private bootstrapTerminalToolsInBackground(containerId: string): void {
    const bootstrap = [
      '(command -v curl >/dev/null 2>&1) || ((apt-get update >/dev/null 2>&1 && apt-get install -y --no-install-recommends curl >/dev/null 2>&1) || (apk add --no-cache curl >/dev/null 2>&1) || (microdnf install -y curl >/dev/null 2>&1) || true)',
      '(command -v nmap >/dev/null 2>&1) || ((apt-get update >/dev/null 2>&1 && apt-get install -y --no-install-recommends nmap >/dev/null 2>&1) || (apk add --no-cache nmap >/dev/null 2>&1) || (microdnf install -y nmap >/dev/null 2>&1) || true)',
      '(command -v ss >/dev/null 2>&1 || command -v netstat >/dev/null 2>&1) || ((apt-get update >/dev/null 2>&1 && apt-get install -y --no-install-recommends iproute2 net-tools >/dev/null 2>&1) || (apk add --no-cache iproute2 net-tools >/dev/null 2>&1) || (microdnf install -y iproute net-tools >/dev/null 2>&1) || true)',
      'echo "[terminal-bootstrap] done" >/tmp/terminal-bootstrap.log 2>&1 || true',
    ].join(' ; ');

    void (async () => {
      try {
        const container = this.docker.getContainer(containerId);
        const exec = await container.exec({
          AttachStdin: false,
          AttachStdout: false,
          AttachStderr: false,
          Tty: false,
          Cmd: ['/bin/sh', '-lc', bootstrap],
        });
        await exec.start({ Detach: true, Tty: false } as any);
      } catch (err) {
        this.logger.debug(`Terminal tools bootstrap skipped: ${err instanceof Error ? err.message : String(err)}`);
      }
    })();
  }
}
