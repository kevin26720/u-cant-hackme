import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AdminView } from '@/components/skill-tree/admin/admin-view';
import { AdminSurveysTab } from '@/components/skill-tree/admin/admin-surveys-tab';
import { PostChallengeSurvey } from '@/components/survey/post-challenge-survey';
import { SURVEY_SETTLE_MS, SurveyHost } from '@/components/survey/survey-host';
import { SurveyIntroBanner, surveyIntroKey } from '@/components/survey/survey-intro-banner';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCelebrationGate } from '@/lib/celebration-gate';
import { canViewSurveys } from '@/lib/roles';
import { useSurveyStore } from '@/lib/survey-store';
import { isSurveyComplete, EMPTY_ANSWERS, type SurveySummary } from '@/lib/surveys';

jest.mock('next/link', () => ({ __esModule: true, default: ({ href, children, ...p }: any) => <a href={href} {...p}>{children}</a> }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  const stub = () => jest.fn().mockResolvedValue([]);
  return {
    ...actual,
    api: {
      ...actual.api,
      surveys: { pending: jest.fn(), submit: jest.fn() },
      admin: { ...actual.api.admin, surveys: jest.fn(), instances: stub(), auditLogs: stub(), users: stub(), tickets: stub(), ticketsSummary: stub(), templates: stub() },
      events: { ...actual.api.events, list: stub() },
    },
  };
});
const surveys = api.surveys as unknown as Record<string, jest.Mock>;
const admin = api.admin as unknown as Record<string, jest.Mock>;

const candidate = { templateId: 't1', title: 'SQLi básico', difficulty: 'easy', minutes: 30 };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useRealTimers();
  localStorage.clear();
  useAuth.setState({ user: { id: 'u1', email: 'u@x.io', role: 'user' }, isLoading: false });
  useSurveyStore.setState({ candidate: null });
  useCelebrationGate.setState({ active: 0 });
});

async function fillAll() {
  await userEvent.click(screen.getByRole('radio', { name: /4 de 5/ }));
  await userEvent.click(screen.getByRole('radio', { name: 'más difícil de lo indicado' }));
  await userEvent.click(screen.getByRole('radio', { name: 'algo útiles' }));
  await userEvent.click(screen.getByRole('radio', { name: 'más tiempo del estimado' }));
}

describe('PostChallengeSurvey', () => {
  it('needs the four closed answers to send; the comment is optional and sent trimmed', async () => {
    surveys.submit.mockResolvedValue({ ok: true });
    const onClose = jest.fn();
    render(<PostChallengeSurvey candidate={candidate} onClose={onClose} />);
    const send = screen.getByRole('button', { name: 'enviar' });
    expect(send).toBeDisabled();
    await fillAll();
    expect(send).toBeEnabled();
    await userEvent.type(screen.getByLabelText(/sugerencia/), '  buen reto  ');
    await userEvent.click(send);
    expect(surveys.submit).toHaveBeenCalledWith({
      template_id: 't1', skipped: false, satisfaction: 4, difficulty_felt: 'harder', hints_usefulness: 'partial', time_felt: 'more', comment: 'buen reto',
    });
    expect(await screen.findByText(/Gracias por tu opinión/)).toBeInTheDocument();
  });

  it('can always be skipped, with the button or Escape, and says so to the server', async () => {
    surveys.submit.mockResolvedValue({ ok: true });
    const onClose = jest.fn();
    const { unmount } = render(<PostChallengeSurvey candidate={candidate} onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'omitir encuesta' }));
    expect(surveys.submit).toHaveBeenCalledWith({ template_id: 't1', skipped: true });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    unmount();
    onClose.mockClear();
    render(<PostChallengeSurvey candidate={candidate} onClose={onClose} />);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('holds a celebration slot while it is open and frees it on close', () => {
    const { unmount } = render(<PostChallengeSurvey candidate={candidate} onClose={jest.fn()} />);
    expect(useCelebrationGate.getState().active).toBe(1);
    unmount();
    expect(useCelebrationGate.getState().active).toBe(0);
  });

  it('keeps the form and shows the error when sending fails', async () => {
    surveys.submit.mockRejectedValue(new Error('boom'));
    render(<PostChallengeSurvey candidate={candidate} onClose={jest.fn()} />);
    await fillAll();
    await userEvent.click(screen.getByRole('button', { name: 'enviar' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'enviar' })).toBeEnabled();
  });

  it('isSurveyComplete', () => {
    expect(isSurveyComplete(EMPTY_ANSWERS)).toBe(false);
    expect(isSurveyComplete({ satisfaction: 3, difficulty_felt: 'easier', hints_usefulness: 'none', time_felt: 'less', comment: '' })).toBe(true);
  });
});

describe('SurveyHost — never together with another animation', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('waits for every celebration to end, then asks the server and opens the modal', async () => {
    surveys.pending.mockResolvedValue({ eligible: true });
    useCelebrationGate.setState({ active: 1 }); // "reto completado" on screen
    useSurveyStore.setState({ candidate });
    render(<SurveyHost />);
    await act(async () => { jest.advanceTimersByTime(SURVEY_SETTLE_MS * 3); });
    expect(surveys.pending).not.toHaveBeenCalled();
    expect(screen.queryByTestId('survey-modal')).not.toBeInTheDocument();

    act(() => useCelebrationGate.setState({ active: 0 }));
    await act(async () => { jest.advanceTimersByTime(SURVEY_SETTLE_MS - 100); });
    expect(surveys.pending).not.toHaveBeenCalled(); // still settling
    await act(async () => { jest.advanceTimersByTime(200); });
    expect(surveys.pending).toHaveBeenCalledWith('t1');
    expect(await screen.findByTestId('survey-modal')).toBeInTheDocument();
    expect(useCelebrationGate.getState().active).toBe(1); // it holds a slot too
  });

  it('a celebration that starts while it is settling postpones it', async () => {
    surveys.pending.mockResolvedValue({ eligible: true });
    useSurveyStore.setState({ candidate });
    render(<SurveyHost />);
    await act(async () => { jest.advanceTimersByTime(SURVEY_SETTLE_MS - 300); });
    act(() => useCelebrationGate.setState({ active: 1 })); // e.g. the creator unlock
    await act(async () => { jest.advanceTimersByTime(SURVEY_SETTLE_MS * 2); });
    expect(surveys.pending).not.toHaveBeenCalled();
    expect(screen.queryByTestId('survey-modal')).not.toBeInTheDocument();
  });

  it('shows nothing when the server says it does not apply (community, answered, skipped)', async () => {
    surveys.pending.mockResolvedValue({ eligible: false });
    useSurveyStore.setState({ candidate });
    render(<SurveyHost />);
    await act(async () => { jest.advanceTimersByTime(SURVEY_SETTLE_MS + 100); });
    expect(screen.queryByTestId('survey-modal')).not.toBeInTheDocument();
    expect(useSurveyStore.getState().candidate).toBeNull();
  });

  it('never blocks the player when the check fails', async () => {
    surveys.pending.mockRejectedValue(new Error('offline'));
    useSurveyStore.setState({ candidate });
    render(<SurveyHost />);
    await act(async () => { jest.advanceTimersByTime(SURVEY_SETTLE_MS + 100); });
    expect(screen.queryByTestId('survey-modal')).not.toBeInTheDocument();
    expect(useSurveyStore.getState().candidate).toBeNull();
  });
});

describe('SurveyIntroBanner', () => {
  it('shows once per account and stays closed after closing it', async () => {
    const { unmount } = render(<SurveyIntroBanner />);
    expect(await screen.findByTestId('survey-intro')).toHaveTextContent(/Tu opinión importa/);
    await userEvent.click(screen.getByRole('button', { name: 'cerrar aviso' }));
    expect(screen.queryByTestId('survey-intro')).not.toBeInTheDocument();
    expect(localStorage.getItem(surveyIntroKey('u1'))).toBe('1');
    unmount();
    render(<SurveyIntroBanner />);
    expect(screen.queryByTestId('survey-intro')).not.toBeInTheDocument();
  });
  it('shows nothing without a session', () => {
    useAuth.setState({ user: null, isLoading: false });
    render(<SurveyIntroBanner />);
    expect(screen.queryByTestId('survey-intro')).not.toBeInTheDocument();
  });
});

const summary = (over: Partial<SurveySummary> = {}): SurveySummary => ({
  answered: 8, skipped: 2, participation: 0.8, avg_satisfaction: 4.25, satisfaction: [0, 1, 1, 3, 3],
  difficulty: { low: 1, as_stated: 5, high: 2 }, time: { low: 2, as_stated: 4, high: 2 },
  hints: { none: 2, useful: 3, partial: 2, not_useful: 1 },
  by_difficulty: [{ difficulty: 'easy', answered: 8, easier: 1, as_stated: 5, harder: 2, time_less: 2, time_as_stated: 4, time_more: 2 }],
  templates: [{ id: 't1', name: 'SQLi', difficulty: 'easy', answered: 5, skipped: 1, avg_satisfaction: 4.6 }, { id: 't2', name: 'XSS', difficulty: 'easy', answered: 3, skipped: 1, avg_satisfaction: 3.5 }],
  best: { id: 't1', name: 'SQLi', difficulty: 'easy', answered: 5, skipped: 1, avg_satisfaction: 4.6 },
  worst: { id: 't2', name: 'XSS', difficulty: 'easy', answered: 3, skipped: 1, avg_satisfaction: 3.5 },
  comments: [{ template: 'SQLi', satisfaction: 5, comment: 'me encantó', created_at: '2026-12-14T10:00:00Z' }],
  ...over,
});

describe('AdminSurveysTab', () => {
  it('shows the KPIs and the charts, and narrows everything to one challenge', async () => {
    admin.surveys.mockResolvedValue(summary());
    render(<AdminSurveysTab />);
    expect(await screen.findByTestId('kpi-answered')).toHaveTextContent('8');
    expect(screen.getByTestId('kpi-participation')).toHaveTextContent('80%');
    expect(screen.getByTestId('kpi-participation')).toHaveTextContent('2 omitidas');
    expect(screen.getByTestId('kpi-avg')).toHaveTextContent('4.25 / 5');
    expect(screen.getByTestId('kpi-best')).toHaveTextContent('SQLi');
    expect(screen.getByTestId('kpi-worst')).toHaveTextContent('XSS');
    for (const id of ['chart-satisfaction', 'chart-hints', 'chart-difficulty', 'chart-time', 'surveys-comments']) expect(screen.getByTestId(id)).toBeInTheDocument();
    expect(screen.getByTestId('difficulty-easy')).toHaveTextContent('acorde 63%');
    expect(screen.getByText('me encantó')).toBeInTheDocument();
    expect(admin.surveys).toHaveBeenLastCalledWith(undefined);

    await userEvent.selectOptions(screen.getByLabelText('reto oficial'), 't2');
    await waitFor(() => expect(admin.surveys).toHaveBeenLastCalledWith('t2'));
  });

  it('explains when there are no surveys yet', async () => {
    admin.surveys.mockResolvedValue(summary({ answered: 0, skipped: 0, participation: 0, avg_satisfaction: 0, best: null, worst: null, templates: [], comments: [], by_difficulty: [] }));
    render(<AdminSurveysTab />);
    expect(await screen.findByTestId('surveys-empty')).toBeInTheDocument();
    expect(screen.getByTestId('kpi-avg')).toHaveTextContent('—');
  });

  it('shows the error the server gave', async () => {
    admin.surveys.mockRejectedValue(new Error('x'));
    render(<AdminSurveysTab />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});

describe('who sees the Satisfacción tab', () => {
  it('only admins: neither moderadores nor players', () => {
    expect(canViewSurveys({ role: 'admin' })).toBe(true);
    for (const role of ['moderador', 'user', '', undefined]) expect(canViewSurveys({ role })).toBe(false);

    admin.surveys.mockResolvedValue(summary());
    for (const [role, visible] of [['user', false], ['moderador', false], ['admin', true]] as const) {
      useAuth.setState({ user: { id: 'x', email: 'x@x.io', role }, isLoading: false });
      const { unmount } = render(<AdminView />);
      expect(!!screen.queryByRole('button', { name: /satisfacción/ })).toBe(visible);
      unmount();
    }
  });
});
