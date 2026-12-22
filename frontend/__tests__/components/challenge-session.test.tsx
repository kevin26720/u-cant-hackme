import React from 'react';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { api, ApiError } from '@/lib/api';
import { GENERAL_OBJECTIVE, objectiveText } from '@/components/skill-tree/challenge-objective';
import { LAB_RELEASED_NOTICE, useChallengeSession } from '@/components/skill-tree/use-challenge-session';
import { ChallengeBriefingCard } from '@/components/skill-tree/challenge-detail-view';
import type { SkillNode } from '@/components/skill-tree/types';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: {
      labs: { template: jest.fn(), active: jest.fn(), start: jest.fn(), stop: jest.fn(), heartbeat: jest.fn() },
      flags: { submit: jest.fn() },
    },
  };
});
// One stable user object, as the real auth store keeps it (a new one per render would re-run the "active lab" lookup).
jest.mock('@/lib/auth', () => {
  const auth = { user: { id: 'u1', role: 'user' } };
  return { useAuth: () => auth };
});
jest.mock('@/components/skill-tree/use-hint-state', () => ({
  useHintState: () => ({ state: null, revealing: false, error: null, reveal: jest.fn(), refresh: jest.fn() }),
}));
jest.mock('@/lib/progress-events', () => ({ notifyProgress: jest.fn() }));
jest.mock('@/lib/survey-store', () => ({ useSurveyStore: { getState: () => ({ request: jest.fn() }) } }));

const node = (over: Partial<SkillNode> = {}): SkillNode => ({
  id: 'web-1', branch: 'web', color: '#9BE801', x: 0, y: 0, icon: 'node', title: 'Reto A',
  description: 'Descripción corta del mapa.', status: 'available', prerequisiteIds: [], templateId: 'tpl-a', ...over,
});

const template = (over: Record<string, unknown> = {}) => ({
  id: 'tpl-a', name: 'tree-a', difficulty: 'easy', max_time_minutes: 30, ports: [80], flags: [{ points: 100 }],
  delivery_mode: 'container', description: '', generated_by: null, ...over,
});

const L = api.labs as unknown as Record<string, jest.Mock>;
const F = api.flags as unknown as Record<string, jest.Mock>;

beforeEach(() => {
  jest.clearAllMocks();
  L.template.mockResolvedValue(template());
  L.heartbeat.mockResolvedValue({});
});

describe('objectiveText', () => {
  const dl = { delivery_mode: 'download', description: 'Encuentra la clave y envíala como CTF{clave}.' };

  it('gives the download template description, which says what exactly to find', () => {
    expect(objectiveText(node(), dl, false)).toBe(dl.description);
  });

  it('gives the general objective to container labs and to downloads with no description of their own', () => {
    expect(objectiveText(node(), { ...dl, delivery_mode: 'container' }, false)).toBe(GENERAL_OBJECTIVE.container);
    // A community challenge: its node description IS the template description, so it is not repeated.
    expect(objectiveText(node({ description: dl.description }), dl, false)).toBe(GENERAL_OBJECTIVE.download);
    expect(objectiveText(node(), { ...dl, description: '   ' }, false)).toBe(GENERAL_OBJECTIVE.download);
  });

  it('is empty for locked nodes and while the template is not loaded', () => {
    expect(objectiveText(node(), dl, true)).toBeNull();
    expect(objectiveText(node(), null, false)).toBeNull();
  });
});

describe('useChallengeSession: one lab at a time', () => {
  const other = { id: 'inst-b', template_id: 'tpl-b', vpn_ip: '10.0.0.9' };

  async function startWithAnotherRunning() {
    L.active.mockResolvedValue(other);
    L.start.mockRejectedValueOnce(new ApiError(400, 'You already have a running lab. Stop it before starting a new one.'));
    const hook = renderHook(() => useChallengeSession(node(), undefined, (id) => (id === 'tpl-b' ? 'Reto B' : undefined)));
    await waitFor(() => expect(hook.result.current.loadingReal).toBe(false));
    await act(() => hook.result.current.handleStart());
    return hook;
  }

  it('asks to switch, naming the other challenge by its map title, instead of only failing', async () => {
    const { result } = await startWithAnotherRunning();
    expect(result.current.labSwitch).toEqual({ instanceId: 'inst-b', title: 'Reto B' });
    expect(result.current.notice).toBeNull();
  });

  it('"Detenerlo y abrir este" stops the other lab first, then starts this one', async () => {
    const { result } = await startWithAnotherRunning();
    const order: string[] = [];
    L.stop.mockImplementation(async (id: string) => void order.push(`stop:${id}`));
    L.start.mockImplementation(async (id: string) => {
      order.push(`start:${id}`);
      return { id: 'inst-a', template_id: 'tpl-a', vpn_ip: '10.0.0.5' };
    });
    await act(() => result.current.confirmLabSwitch());
    expect(order).toEqual(['stop:inst-b', 'start:tpl-a']);
    expect(result.current.labSwitch).toBeNull();
    expect(result.current.instance?.id).toBe('inst-a');
  });

  it('still opens this one when the other lab was already gone (404 on stop)', async () => {
    const { result } = await startWithAnotherRunning();
    L.stop.mockRejectedValue(new ApiError(404, 'not found'));
    L.start.mockResolvedValue({ id: 'inst-a', template_id: 'tpl-a', vpn_ip: '10.0.0.5' });
    await act(() => result.current.confirmLabSwitch());
    expect(result.current.instance?.id).toBe('inst-a');
  });

  it('cancelling stops nothing and starts nothing', async () => {
    const { result } = await startWithAnotherRunning();
    L.start.mockClear();
    act(() => result.current.cancelLabSwitch());
    expect(result.current.labSwitch).toBeNull();
    expect(L.stop).not.toHaveBeenCalled();
    expect(L.start).not.toHaveBeenCalled();
  });

  it('another 400 never offers to stop the running lab', async () => {
    L.active.mockResolvedValue(other);
    L.start.mockRejectedValueOnce(new ApiError(400, 'El reto no tiene una flag configurada; avisa a un administrador.'));
    const { result } = renderHook(() => useChallengeSession(node()));
    await waitFor(() => expect(result.current.loadingReal).toBe(false));
    await act(() => result.current.handleStart());
    expect(result.current.labSwitch).toBeNull();
    expect(result.current.notice?.kind).toBe('error');
  });

  it('a 400 with no other lab running stays a plain error', async () => {
    L.active.mockResolvedValue(null);
    L.start.mockRejectedValueOnce(new ApiError(400, 'You already have a running lab. Stop it before starting a new one.'));
    const { result } = renderHook(() => useChallengeSession(node()));
    await waitFor(() => expect(result.current.loadingReal).toBe(false));
    await act(() => result.current.handleStart());
    expect(result.current.labSwitch).toBeNull();
    expect(result.current.notice).toEqual({ kind: 'error', text: 'You already have a running lab. Stop it before starting a new one.' });
  });
});

describe('useChallengeSession: a correct flag closes the lab', () => {
  async function solved(labReleased: boolean) {
    L.active.mockResolvedValue({ id: 'inst-a', template_id: 'tpl-a', vpn_ip: '10.0.0.5' });
    F.submit.mockResolvedValue({ correct: true, points: 100, lab_released: labReleased });
    const { result } = renderHook(() => useChallengeSession(node()));
    await waitFor(() => expect(result.current.instance?.id).toBe('inst-a'));
    act(() => result.current.setFlag('CTF{x}'));
    await act(() => result.current.handleSubmitFlag({ preventDefault() {} } as React.FormEvent));
    return result;
  }

  it('forgets the instance and says the lab was closed when the backend released it', async () => {
    const result = await solved(true);
    expect(result.current.instance).toBeNull();
    expect(result.current.notice).toEqual({ kind: 'ok', text: LAB_RELEASED_NOTICE });
  });

  it('keeps the instance when the backend did not release it', async () => {
    const result = await solved(false);
    expect(result.current.instance?.id).toBe('inst-a');
    expect(result.current.notice).toBeNull();
  });
});

describe('ChallengeBriefingCard objective block', () => {
  function session(over: Record<string, unknown> = {}) {
    return {
      flag: '', setFlag: jest.fn(), notice: null, celebration: null, dismissCelebration: jest.fn(), starting: false,
      submitting: false, realTemplate: null, loadingReal: false, connected: true, locked: false, level: 'básico',
      duration: '30 min', points: 100, instance: null, stopping: false,
      hints: { state: null, revealing: false, error: null, reveal: jest.fn(), refresh: jest.fn() }, isAdmin: false,
      handleStart: jest.fn(), handleStop: jest.fn(), handleSubmitFlag: jest.fn(),
      labSwitch: null, switching: false, confirmLabSwitch: jest.fn(), cancelLabSwitch: jest.fn(), ...over,
    } as never;
  }
  const vpn = { vpnStatus: 'disconnected', tunnelIp: null, openVpnModal: jest.fn() } as never;

  it('shows the download objective as plain text, never as HTML', () => {
    render(
      <ChallengeBriefingCard
        node={node()} allNodes={[]} vpn={vpn} onBack={jest.fn()}
        session={session({ realTemplate: template({ delivery_mode: 'download', description: 'Busca <b>x</b> en el disco.' }) })}
      />,
    );
    const box = screen.getByTestId('challenge-objective');
    expect(box).toHaveTextContent('Busca <b>x</b> en el disco.');
    expect(box.querySelector('b')).toBeNull();
  });

  it('asks before switching labs, naming the one that is running', () => {
    render(
      <ChallengeBriefingCard
        node={node()} allNodes={[]} vpn={vpn} onBack={jest.fn()}
        session={session({ labSwitch: { instanceId: 'inst-b', title: 'Reto B' } })}
      />,
    );
    expect(screen.getByText('Ya tienes un laboratorio en marcha')).toBeInTheDocument();
    expect(screen.getByText(/Tienes abierto «Reto B»/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Detenerlo y abrir este' })).toBeInTheDocument();
  });
});
