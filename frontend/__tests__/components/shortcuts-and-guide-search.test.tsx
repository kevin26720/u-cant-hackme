import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppSidebar } from '@/components/skill-tree/app-shell';
import { DocumentationScreen } from '@/components/documentation/documentation-screen';
import { LandingFooter, COPY } from '@/components/landing';
import { FOCUS_SEARCH_EVENT } from '@/components/skill-tree/keyboard-shortcuts';

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }), usePathname: () => '/' }));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { ...actual.api, auth: { ...actual.api.auth, reportAccessProblem: jest.fn() } } };
});

describe('keyboard shortcuts', () => {
  const setup = () => {
    const onNavigate = jest.fn();
    render(<AppSidebar active="retos" isAdmin={false} onNavigate={onNavigate} />);
    return onNavigate;
  };

  it('«g» and a letter go to a section', async () => {
    const onNavigate = setup();
    await userEvent.keyboard('gr');
    expect(onNavigate).toHaveBeenCalledWith('ranking');
    await userEvent.keyboard('ge');
    expect(onNavigate).toHaveBeenCalledWith('eventos');
    await userEvent.keyboard('gh');
    expect(onNavigate).toHaveBeenCalledWith('ayuda');
  });

  it('«/» asks the map search box to take the focus', async () => {
    setup();
    const seen = jest.fn();
    window.addEventListener(FOCUS_SEARCH_EVENT, seen);
    await userEvent.keyboard('/');
    expect(seen).toHaveBeenCalledTimes(1);
    window.removeEventListener(FOCUS_SEARCH_EVENT, seen);
  });

  it('«?» lists the shortcuts and Esc closes the list', async () => {
    setup();
    await userEvent.keyboard('?');
    expect(await screen.findByTestId('shortcuts-dialog')).toHaveTextContent('Ir a Ranking');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('shortcuts-dialog')).not.toBeInTheDocument();
  });

  it('does nothing while the person types in a field or has a modifier pressed', async () => {
    const onNavigate = setup();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    await userEvent.keyboard('gr?');
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.queryByTestId('shortcuts-dialog')).not.toBeInTheDocument();
    input.remove();
    fireEvent.keyDown(document.body, { key: 'g', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'r' });
    expect(onNavigate).not.toHaveBeenCalled();
  });
});

describe('search of the guide', () => {
  it('hides the sections that do not match (ignoring accents) and says how many remain', async () => {
    render(<DocumentationScreen />);
    await userEvent.type(screen.getByLabelText('Buscar en la guía'), 'openvpn');
    expect(screen.getByTestId('doc-search-status')).toHaveTextContent(/secci(ón coincide|ones coinciden)/);
    const hidden = document.querySelector('style')?.textContent ?? '';
    expect(hidden).toContain('#ciberseguridad{display:none}');
    expect(hidden).not.toContain('#vpn{display:none}');
    // The side index keeps only what matches.
    const index = screen.getByRole('navigation', { name: 'Índice de la documentación' });
    expect(index).toHaveTextContent('Conexión OpenVPN');
    expect(index).not.toHaveTextContent('Foro');
  });

  it('with no result it says so and keeps «Ayuda y soporte» visible', async () => {
    render(<DocumentationScreen />);
    await userEvent.type(screen.getByLabelText('Buscar en la guía'), 'zzzxqw');
    expect(screen.getByTestId('doc-search-status')).toHaveTextContent('Ninguna sección coincide');
    expect(document.querySelector('style')?.textContent).not.toContain('#ayuda{display:none}');
    await userEvent.click(screen.getByRole('button', { name: 'Borrar búsqueda' }));
    expect(screen.getByLabelText('Buscar en la guía')).toHaveValue('');
  });

  it('the documentation orders the VPN before starting the challenge', () => {
    render(<DocumentationScreen />);
    const steps = Array.from(document.querySelectorAll('#laboratorios ol li')).map((li) => li.textContent ?? '');
    const vpn = steps.findIndex((t) => /Conecta tu VPN/.test(t));
    const start = steps.findIndex((t) => /iniciar reto/.test(t));
    expect(vpn).toBeGreaterThanOrEqual(0);
    expect(vpn).toBeLessThan(start);
  });
});

describe('Contáctanos', () => {
  it('is in the landing footer (both languages) and in the documentation, and opens the contact dialog', async () => {
    for (const lang of ['es', 'en'] as const) {
      const { unmount } = render(<LandingFooter t={COPY[lang]} />);
      expect(screen.getByRole('button', { name: COPY[lang].contact })).toBeInTheDocument();
      unmount();
    }
    render(<DocumentationScreen />);
    await userEvent.click(screen.getByRole('button', { name: 'Contáctanos' }));
    expect(await screen.findByRole('dialog', { name: 'Contáctanos' })).toBeInTheDocument();
  });
});
