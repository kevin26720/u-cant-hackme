import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { HintsBlock, SolutionBlock } from '@/components/skill-tree/challenge-guides';
import { api, ApiError } from '@/lib/api';
import type { HintState } from '@/lib/types';

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return {
    ...actual,
    api: { ...actual.api, labs: { ...actual.api.labs, solution: jest.fn() } },
  };
});

const state = (over: Partial<HintState> = {}): HintState => ({
  total: 3, revealed: [], points: 100, points_now: 100, points_next: 77, solved: false, ...over,
});

beforeEach(() => jest.clearAllMocks());

describe('HintsBlock (Phase 8G)', () => {
  it('shows k/N, the cost of the next hint and asks for confirmation with the points left', () => {
    const onReveal = jest.fn();
    render(<HintsBlock state={state({ revealed: ['mira el formulario, con calma'], points_now: 77, points_next: 53 })}
      revealing={false} onReveal={onReveal} color="#9BE801" />);
    expect(screen.getByText('Pistas (1/3)')).toBeInTheDocument();
    expect(screen.getByText('mira el formulario, con calma')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver pista 2 (−24 pts)' }));
    expect(onReveal).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog', { name: 'confirmar pista' });
    expect(dialog).toHaveTextContent('te dará 53 pts en lugar de 77 pts');
    fireEvent.click(screen.getByRole('button', { name: 'cancelar' }));
    expect(onReveal).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver pista 2 (−24 pts)' }));
    fireEvent.click(screen.getByRole('button', { name: 'ver pista 2' }));
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('lists every revealed hint in order and offers no more when all are open', () => {
    render(<HintsBlock state={state({ revealed: ['uno', 'dos', 'tres'], points_now: 30, points_next: 30 })}
      revealing={false} onReveal={jest.fn()} color="#9BE801" />);
    expect(screen.getByText('Pistas (3/3)')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual(['1.uno', '2.dos', '3.tres']);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('ya has visto todas las pistas.')).toBeInTheDocument();
  });

  it('after solving, hints are free and open without confirmation', () => {
    const onReveal = jest.fn();
    render(<HintsBlock state={state({ solved: true, points_now: 100, points_next: 100 })}
      revealing={false} onReveal={onReveal} color="#9BE801" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver pista 1 (sin coste)' }));
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('says so when the challenge has no hints, and disables the button while revealing', () => {
    const { rerender } = render(<HintsBlock state={state({ total: 0, points_next: 100 })} revealing={false} onReveal={jest.fn()} color="#fff" />);
    expect(screen.getByText('este reto no tiene pistas.')).toBeInTheDocument();
    rerender(<HintsBlock state={state()} revealing onReveal={jest.fn()} color="#fff" />);
    expect(screen.getByRole('button', { name: /Ver pista 1/ })).toBeDisabled();
  });
});

describe('SolutionBlock (Phase 8G)', () => {
  it('is locked until the challenge is solved and never asks the API for it', () => {
    render(<SolutionBlock templateId="t1" unlocked={false} color="#9BE801" />);
    expect(screen.getByText('Resuelve el reto para ver la guía')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(api.labs.solution).not.toHaveBeenCalled();
  });

  it('loads the writeup when unlocked and renders it as Markdown', async () => {
    (api.labs.solution as jest.Mock).mockResolvedValue({ solution_md: '# Guía\n\n1. Envía `\' OR 1=1 --`\n2. Lee **la flag**\n' });
    render(<SolutionBlock templateId="t1" unlocked color="#9BE801" />);
    fireEvent.click(screen.getByRole('button', { name: 'ver guía' }));
    expect(await screen.findByRole('heading', { name: 'Guía' })).toBeInTheDocument();
    expect(api.labs.solution).toHaveBeenCalledWith('t1');
    expect(screen.getByText("' OR 1=1 --").tagName).toBe('CODE');
    expect(screen.getByText('la flag').tagName).toBe('STRONG');
  });

  it('says when a challenge has no writeup yet', async () => {
    (api.labs.solution as jest.Mock).mockRejectedValue(new ApiError(404, 'Este reto no tiene guía'));
    render(<SolutionBlock templateId="t2" unlocked color="#9BE801" />);
    fireEvent.click(screen.getByRole('button', { name: 'ver guía' }));
    expect(await screen.findByText('este reto todavía no tiene guía.')).toBeInTheDocument();
  });
});
