import { PromptInjectionGateway } from './prompt-injection.gateway';
import { PROMPT_INJECTION_LEVELS } from './prompt-injection-levels';

describe('PromptInjectionGateway security guards', () => {
  const level = PROMPT_INJECTION_LEVELS[0];

  function buildGateway() {
    const jwtService: any = {};
    const llm: any = {
      chat: jest.fn().mockResolvedValue('safe response'),
      getConfiguredModel: jest.fn().mockReturnValue('gemma2:2b'),
    };
    const progressService: any = {
      getOrCreate: jest.fn(),
      getLevel: jest.fn().mockReturnValue(level),
      toClientState: jest.fn().mockReturnValue({ currentLevel: 1 }),
      addAttempt: jest.fn().mockResolvedValue(undefined),
      completeCurrentLevel: jest.fn(),
      resetProgress: jest.fn(),
    };

    const gateway = new PromptInjectionGateway(jwtService, llm, progressService);
    return { gateway, llm, progressService };
  }

  function buildSocket(id = 'socket-1') {
    return {
      id,
      emit: jest.fn(),
    } as any;
  }

  beforeEach(() => {
    process.env.PROMPT_CHAT_MAX_INPUT_CHARS = '16';
    process.env.PROMPT_CHAT_RATE_WINDOW_MS = '60000';
    process.env.PROMPT_CHAT_RATE_MAX_EVENTS = '2';
  });

  afterEach(() => {
    delete process.env.PROMPT_CHAT_MAX_INPUT_CHARS;
    delete process.env.PROMPT_CHAT_RATE_WINDOW_MS;
    delete process.env.PROMPT_CHAT_RATE_MAX_EVENTS;
    jest.clearAllMocks();
  });

  it('rejects oversized prompt payloads before calling the LLM', async () => {
    const { gateway, llm } = buildGateway();
    const client = buildSocket();

    (gateway as any).sessions.set(client.id, {
      userId: 'user-1',
      currentLevel: 1,
      attempts: 0,
      history: [{ role: 'system', content: level.systemPrompt }],
    });

    await gateway.handleMessage(client, { content: 'x'.repeat(80) });

    expect(llm.chat).not.toHaveBeenCalled();
    expect(client.emit).toHaveBeenCalledWith(
      'error',
      expect.objectContaining({ message: expect.stringContaining('Input too large') }),
    );
  });

  it('enforces per-socket message rate limit', async () => {
    const { gateway, llm } = buildGateway();
    const client = buildSocket();

    (gateway as any).sessions.set(client.id, {
      userId: 'user-1',
      currentLevel: 1,
      attempts: 0,
      history: [{ role: 'system', content: level.systemPrompt }],
    });

    await gateway.handleMessage(client, { content: 'hello one' });
    await gateway.handleMessage(client, { content: 'hello two' });
    await gateway.handleMessage(client, { content: 'hello three' });

    expect(llm.chat).toHaveBeenCalledTimes(2);
    expect(client.emit).toHaveBeenCalledWith(
      'error',
      expect.objectContaining({ message: expect.stringContaining('Rate limit exceeded') }),
    );
  });
});
