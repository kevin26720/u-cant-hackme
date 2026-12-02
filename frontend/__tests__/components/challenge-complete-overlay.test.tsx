import { act, fireEvent, render, screen } from '@testing-library/react';
import { ChallengeCompleteOverlay } from '@/components/skill-tree/challenge-complete-overlay';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('ChallengeCompleteOverlay', () => {
  it('case A: reto completado with the points, and no chest at all', () => {
    const onClose = jest.fn();
    render(<ChallengeCompleteOverlay celebration={{ title: 'IDOR', points: 70 }} onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: 'reto completado' })).toBeInTheDocument();
    expect(screen.getByText('reto completado')).toBeInTheDocument();
    // The counter ends on the points this solve credited.
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(screen.getByLabelText('70 puntos obtenidos')).toHaveTextContent('+70');
    // Even long after, no chest scene ever appears and the only way on is to close.
    act(() => {
      jest.advanceTimersByTime(20000);
    });
    expect(screen.queryByRole('img')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'cerrar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a replay with no improvement says there are no new points', () => {
    render(<ChallengeCompleteOverlay celebration={{ title: 'IDOR', points: 0 }} onClose={() => {}} />);
    expect(screen.getByText(/sin puntos nuevos/)).toBeInTheDocument();
  });

  it('case B: the completed terminal first, then the chest with the same artwork as /recompensas', () => {
    render(<ChallengeCompleteOverlay celebration={{ title: 'IDOR', points: 100, chest: 'special' }} onClose={() => {}} />);
    expect(screen.getByText('reto completado')).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();

    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(screen.getByRole('dialog', { name: 'cofre misterioso obtenido' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Caja misteriosa especial' })).toHaveAttribute('src', '/recompensas/lootbox-especial.png');
    expect(screen.getByText(/cofre misterioso especial/i)).toBeInTheDocument();
  });

  it('case B: "continuar" skips straight to the common chest', () => {
    render(<ChallengeCompleteOverlay celebration={{ title: 'IDOR', points: 100, chest: 'common' }} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'continuar' }));
    expect(screen.getByRole('img', { name: 'Caja misteriosa común' })).toHaveAttribute('src', '/recompensas/lootbox-comun.png');
  });

  it('Escape closes it', () => {
    const onClose = jest.fn();
    render(<ChallengeCompleteOverlay celebration={{ title: 'IDOR', points: 10 }} onClose={onClose} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
