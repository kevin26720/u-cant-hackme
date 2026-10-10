/**
 * LlmService — DeepSeek client shared by the agentic workflows.
 *
 * DeepSeek exposes an OpenAI-compatible API, so the existing SDK can be used
 * without running a local model container.
 *
 * Configure via .env:
 *   DEEPSEEK_API_KEY=sk-...
 *   DEEPSEEK_BASE_URL=https://api.deepseek.com
 *   DEEPSEEK_GENERATOR_MODEL=deepseek-v4-pro
 *   DEEPSEEK_PROMPT_MODEL=deepseek-v4-flash
 */
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import OpenAI from 'openai';

export interface LlmChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmGenerateOptions {
  messages: LlmChatMessage[];
  /** If true, instruct model to return valid JSON */
  json?: boolean;
  temperature?: number;
  maxTokens?: number;
  /** Route request to a specific provider config. */
  mode?: 'generator' | 'prompt';
}

type LlmMode = 'generator' | 'prompt';

@Injectable()
export class LlmService implements OnModuleInit {
  private readonly logger = new Logger(LlmService.name);
  private readonly clients = new Map<LlmMode, OpenAI>();
  private readonly models = new Map<LlmMode, string>();

  onModuleInit() {
    if (!process.env.DEEPSEEK_API_KEY?.trim()) {
      throw new Error(
        'DEEPSEEK_API_KEY is required. Add it to the root .env file or the deployment secret store.',
      );
    }
    this.configureMode('generator');
    this.configureMode('prompt');
  }

  /**
   * Send a chat completion request.
   * Returns the raw text response.
   */
  async chat(opts: LlmGenerateOptions): Promise<string> {
    const {
      messages,
      json,
      temperature = 0.7,
      maxTokens = 4096,
      mode = 'generator',
    } = opts;

    const client = this.clients.get(mode);
    const model = this.models.get(mode);
    if (!client || !model) {
      throw new Error(`LLM mode not configured: ${mode}`);
    }

    try {
      const response = await client.chat.completions.create({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      });

      const content = response.choices[0]?.message?.content ?? '';
      this.logger.debug(
        `LLM response: ${content.length} chars, ` +
          `tokens=${response.usage?.total_tokens ?? '?'}`,
      );
      return content;
    } catch (err) {
      this.logger.error('LLM request failed', err);
      throw err;
    }
  }

  /**
   * Chat and parse the response as JSON.
   * Retries up to `retries` times if JSON parsing fails.
   */
  async chatJSON<T = Record<string, unknown>>(
    opts: LlmGenerateOptions,
    retries = 2,
  ): Promise<T> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const raw = await this.chat({ ...opts, json: true });
      try {
        return JSON.parse(raw) as T;
      } catch {
        this.logger.warn(
          `JSON parse failed (attempt ${attempt + 1}/${retries + 1}), retrying...`,
        );
        if (attempt === retries) {
          throw new Error(`LLM returned invalid JSON after ${retries + 1} attempts: ${raw.slice(0, 200)}`);
        }
      }
    }
    throw new Error('Unreachable');
  }

  /** Check if the LLM is reachable */
  async healthCheck(): Promise<{ ok: boolean; model: string; provider: string }> {
    const mode: LlmMode = 'generator';
    const client = this.clients.get(mode);
    const model = this.models.get(mode);

    if (!client || !model) {
      return { ok: false, model: 'unconfigured', provider: 'unconfigured' };
    }

    try {
      const res = await this.chat({
        mode,
        messages: [{ role: 'user', content: 'Reply with only: OK' }],
        maxTokens: 10,
      });
      return {
        ok: res.toLowerCase().includes('ok'),
        model,
        provider: client.baseURL,
      };
    } catch {
      return { ok: false, model, provider: client.baseURL };
    }
  }

  getConfiguredModel(mode: LlmMode = 'generator'): string {
    return this.models.get(mode) || 'unconfigured';
  }

  private configureMode(mode: LlmMode): void {
    const cfg = this.resolveConfig(mode);
    this.clients.set(mode, new OpenAI({ baseURL: cfg.baseURL, apiKey: cfg.apiKey }));
    this.models.set(mode, cfg.model);
    this.logger.log(`LLM configured [${mode}] -> model=${cfg.model} baseURL=${cfg.baseURL}`);
  }

  private resolveConfig(mode: LlmMode): { baseURL: string; apiKey: string; model: string } {
    return {
      baseURL: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com',
      apiKey: process.env.DEEPSEEK_API_KEY!.trim(),
      model:
        mode === 'prompt'
          ? process.env.DEEPSEEK_PROMPT_MODEL || 'deepseek-v4-flash'
          : process.env.DEEPSEEK_GENERATOR_MODEL || 'deepseek-v4-pro',
    };
  }
}
