import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TutorialHelp } from '@/components/tutorial/tutorial-help';
import { useAuth } from '@/lib/auth';
import { TUTORIALS, isTutorialSeen, isTutorialSkipped, pendingTopics } from '@/lib/tutorials';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  useAuth.setState({ user: { id: 'u1', email: 'u@x.io', role: 'user' }, isLoading: false });
});

describe('TutorialHelp', () => {
  it('opens by itself the first time and walks the steps in order', async () => {
    const u = userEvent.setup();
    render(<TutorialHelp topics={['retos']} />);
    expect(screen.getByTestId('tutorial-modal')).toBeInTheDocument();
    expect(screen.getByTestId('tutorial-progress')).toHaveTextContent(`1/${TUTORIALS.retos.steps.length}`);
    await u.click(screen.getByTestId('tutorial-next'));
    expect(screen.getByTestId('tutorial-progress')).toHaveTextContent(`2/${TUTORIALS.retos.steps.length}`);
    await u.click(screen.getByRole('button', { name: 'atrás' }));
    expect(screen.getByTestId('tutorial-progress')).toHaveTextContent(`1/`);
  });

  it('finishing it remembers it for the account and it no longer opens', async () => {
    const u = userEvent.setup();
    const { unmount } = render(<TutorialHelp topics={['foro']} />);
    for (let i = 0; i < TUTORIALS.foro.steps.length; i++) await u.click(screen.getByTestId('tutorial-next'));
    expect(screen.queryByTestId('tutorial-modal')).toBeNull();
    expect(isTutorialSeen('u1', 'foro')).toBe(true);
    unmount();
    render(<TutorialHelp topics={['foro']} />);
    expect(screen.queryByTestId('tutorial-modal')).toBeNull();
  });

  it('"no mostrar de nuevo" is permanent; "saltar" only for this session', async () => {
    const u = userEvent.setup();
    const { unmount } = render(<TutorialHelp topics={['eventos']} />);
    await u.click(screen.getByRole('button', { name: 'saltar' }));
    expect(screen.queryByTestId('tutorial-modal')).toBeNull();
    expect(isTutorialSkipped('u1', 'eventos')).toBe(true);
    expect(isTutorialSeen('u1', 'eventos')).toBe(false);
    unmount();
    localStorage.clear();
    render(<TutorialHelp topics={['ranking']} />);
    await u.click(screen.getByRole('button', { name: 'no mostrar de nuevo' }));
    expect(isTutorialSeen('u1', 'ranking')).toBe(true);
  });

  it('the "?" button reopens it on demand, chaining every topic of the screen', async () => {
    const u = userEvent.setup();
    localStorage.setItem('tutorial:u1:ranking', '1');
    localStorage.setItem('tutorial:u1:puntos', '1');
    render(<TutorialHelp topics={['ranking', 'puntos']} />);
    expect(screen.queryByTestId('tutorial-modal')).toBeNull();
    await u.click(screen.getByTestId('tutorial-open'));
    const total = TUTORIALS.ranking.steps.length + TUTORIALS.puntos.steps.length;
    expect(screen.getByTestId('tutorial-progress')).toHaveTextContent(`1/${total}`);
  });

  it('Escape skips it and only unseen topics open automatically', async () => {
    const u = userEvent.setup();
    localStorage.setItem('tutorial:u1:ranking', '1');
    render(<TutorialHelp topics={['ranking', 'puntos']} />);
    expect(screen.getByTestId('tutorial-progress')).toHaveTextContent(`1/${TUTORIALS.puntos.steps.length}`);
    await u.keyboard('{Escape}');
    expect(screen.queryByTestId('tutorial-modal')).toBeNull();
    expect(pendingTopics('u1', ['ranking', 'puntos'])).toEqual([]);
  });

  it('has no admin-module topic', () => {
    expect(Object.keys(TUTORIALS)).not.toContain('admin');
  });
});
