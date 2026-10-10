import { TerminalGateway } from './terminal.gateway';

describe('TerminalGateway security guards', () => {
  function buildGateway() {
    const jwtService: any = {};
    const instanceRepo: any = {};
    return new TerminalGateway(jwtService, instanceRepo);
  }

  function buildSocket(id = 'socket-1') {
    return {
      id,
      emit: jest.fn(),
    } as any;
  }

  beforeEach(() => {
    process.env.TERMINAL_MAX_INPUT_BYTES = '12';
    process.env.TERMINAL_RATE_WINDOW_MS = '60000';
    process.env.TERMINAL_RATE_MAX_EVENTS = '2';
  });

  afterEach(() => {
    delete process.env.TERMINAL_MAX_INPUT_BYTES;
    delete process.env.TERMINAL_RATE_WINDOW_MS;
    delete process.env.TERMINAL_RATE_MAX_EVENTS;
    jest.clearAllMocks();
  });

  it('rejects invalid empty input', () => {
    const gateway = buildGateway();
    const client = buildSocket();

    (gateway as any).sessions.set(client.id, {
      stream: { write: jest.fn() },
      exec: {},
      containerId: 'c1',
    });

    gateway.handleData(client, '');

    expect(client.emit).toHaveBeenCalledWith('err', 'Invalid terminal input');
  });

  it('rejects oversized terminal input', () => {
    const gateway = buildGateway();
    const client = buildSocket();
    const write = jest.fn();

    (gateway as any).sessions.set(client.id, {
      stream: { write },
      exec: {},
      containerId: 'c1',
    });

    gateway.handleData(client, '12345678901234567890');

    expect(write).not.toHaveBeenCalled();
    expect(client.emit).toHaveBeenCalledWith(
      'err',
      expect.stringContaining('Input too large'),
    );
  });

  it('enforces per-socket rate limit on terminal input', () => {
    const gateway = buildGateway();
    const client = buildSocket();
    const write = jest.fn();

    (gateway as any).sessions.set(client.id, {
      stream: { write },
      exec: {},
      containerId: 'c1',
    });

    gateway.handleData(client, 'one');
    gateway.handleData(client, 'two');
    gateway.handleData(client, 'three');

    expect(write).toHaveBeenCalledTimes(2);
    expect(client.emit).toHaveBeenCalledWith('err', 'Rate limit exceeded for terminal input');
  });
});
