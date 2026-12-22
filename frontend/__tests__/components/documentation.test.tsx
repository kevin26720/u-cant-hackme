import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DocumentationScreen } from '@/components/documentation/documentation-screen';
import { DOC_INDEX } from '@/components/documentation/doc-data';
import { LandingNav, LandingFooter, COPY } from '@/components/landing';
import { SettingsScreen } from '@/components/settings/settings-screen';
import LoginPage from '@/app/(auth)/login/page';
import RegisterPage from '@/app/(auth)/register/page';
import { AuthLegalFooter } from '@/components/auth-legal-footer';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth';

jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() } }));
const push = jest.fn();
const back = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push, back }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual('@/lib/api');
  return { ...actual, api: { ...actual.api, auth: { ...actual.api.auth, me: jest.fn(), updateSettings: jest.fn(), socialProviders: jest.fn().mockResolvedValue({ providers: [] }) } } };
});

beforeEach(() => {
  jest.clearAllMocks();
  useAuth.setState({ user: null, isLoading: false });
});

describe('/documentation — structure', () => {
  it('has the unified module title and one section per index entry', () => {
    render(<DocumentationScreen />);
    expect(screen.getByRole('heading', { level: 1, name: 'DOCUMENTACIÓN Y AYUDA' })).toBeInTheDocument();
    for (const entry of DOC_INDEX) {
      const section = document.getElementById(entry.id);
      expect(section).not.toBeNull();
      // Every section is named by its own heading (aria-labelledby).
      expect(within(section as HTMLElement).getByRole('heading', { level: 2 })).toBeInTheDocument();
    }
  });

  it('the side index links to every section by anchor', () => {
    render(<DocumentationScreen />);
    const index = screen.getByRole('navigation', { name: 'Índice de la documentación' });
    const hrefs = within(index).getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(DOC_INDEX.map((e) => `#${e.id}`));
  });

  it('"Volver" goes back, or to the landing when there is no history', async () => {
    render(<DocumentationScreen />);
    Object.defineProperty(window.history, 'length', { value: 3, configurable: true });
    await userEvent.click(screen.getByRole('button', { name: /volver/i }));
    expect(back).toHaveBeenCalledTimes(1);
    Object.defineProperty(window.history, 'length', { value: 1, configurable: true });
    await userEvent.click(screen.getByRole('button', { name: /volver/i }));
    expect(push).toHaveBeenCalledWith('/');
  });
});

describe('/documentation — content', () => {
  it('explains forense, cripto and web with the skills each one trains', () => {
    render(<DocumentationScreen />);
    for (const branch of ['forense', 'cripto', 'web']) {
      const card = screen.getByTestId(`doc-category-${branch}`);
      expect(within(card).getAllByRole('listitem').length).toBeGreaterThanOrEqual(3);
    }
  });

  it('explains the OpenVPN (TCP) connection and shows both indicator states', () => {
    render(<DocumentationScreen />);
    const vpn = document.getElementById('vpn') as HTMLElement;
    expect(vpn).toHaveTextContent('TCP');
    expect(vpn).toHaveTextContent('.ovpn');
    expect(within(vpn).getByText('OFFLINE')).toBeInTheDocument();
    expect(within(vpn).getByText('ONLINE')).toBeInTheDocument();
  });

  it('covers the foro and the support tickets', () => {
    render(<DocumentationScreen />);
    expect(document.getElementById('foro')).toHaveTextContent(/anuncios oficiales/i);
    expect(document.getElementById('soporte')).toHaveTextContent(/ticket/i);
  });

  it('draws the map example with its legend and the event banners with their three states', () => {
    render(<DocumentationScreen />);
    expect(screen.getByRole('img', { name: /ejemplo del mapa de retos/i })).toBeInTheDocument();
    const events = document.getElementById('eventos') as HTMLElement;
    expect(within(events).getByText('Evento activo')).toBeInTheDocument();
    expect(within(events).getByLabelText(/Evento próximo \(bloqueado\)/)).toBeInTheDocument();
    expect(within(events).getByLabelText(/Evento finalizado \(finalizado\)/)).toBeInTheDocument();
  });

  it('keeps the explanatory text in sentence case (no lowercase class on paragraphs)', () => {
    render(<DocumentationScreen />);
    const paragraphs = Array.from(document.querySelectorAll('main p'));
    expect(paragraphs.length).toBeGreaterThan(10);
    for (const p of paragraphs) {
      expect(p.className).not.toMatch(/\blowercase\b/);
      const text = (p.textContent ?? '').trim();
      if (text) expect(text[0]).toBe(text[0].toUpperCase());
    }
  });
});

describe('accesses to the documentation', () => {
  it('the landing nav and footer link to /documentation (both languages)', () => {
    for (const lang of ['es', 'en'] as const) {
      const { unmount } = render(
        <>
          <LandingNav lang={lang} t={COPY[lang]} />
          <LandingFooter t={COPY[lang]} />
        </>,
      );
      const links = screen.getAllByRole('link', { name: COPY[lang].navDocs });
      expect(links).toHaveLength(2);
      links.forEach((a) => expect(a).toHaveAttribute('href', '/documentation'));
      unmount();
    }
  });

  it('Ajustes has a direct link to the documentation', () => {
    render(<SettingsScreen />);
    expect(screen.getByTestId('ajustes-documentation-link')).toHaveAttribute('href', '/documentation');
  });
});

describe('Términos, Privacidad y Ayuda', () => {
  const LINKS: [string, string][] = [
    ['Términos', '/documentation#terminos'],
    ['Privacidad', '/documentation#privacidad'],
    ['Ayuda', '/documentation#ayuda'],
  ];

  it.each([
    ['login', <LoginPage key="l" />],
    ['register', <RegisterPage key="r" />],
    ['auth footer', <AuthLegalFooter key="f" />],
  ])('%s links the three entries to their sections, with no "not connected" notice', async (_name, ui) => {
    render(ui);
    const nav = screen.getByRole('navigation', { name: 'Información legal y ayuda' });
    for (const [label, href] of LINKS) {
      const a = within(nav).getByRole('link', { name: label });
      expect(a).toHaveAttribute('href', href);
      a.addEventListener('click', (e) => e.preventDefault()); // jsdom cannot navigate: the click must still not warn
      await userEvent.click(a);
    }
    expect(toast.info).not.toHaveBeenCalled();
    expect(document.body).not.toHaveTextContent(/no disponible|aún no está conectado/i);
  });

  it('the three anchors exist on /documentation and are in the index', () => {
    render(<DocumentationScreen />);
    for (const id of ['terminos', 'privacidad', 'ayuda']) {
      expect(document.getElementById(id)).not.toBeNull();
      expect(DOC_INDEX.map((e) => e.id)).toContain(id);
    }
  });

  it('Términos states scope, prohibitions, the reserved domain and sanctions', () => {
    render(<DocumentationScreen />);
    const t = document.getElementById('terminos') as HTMLElement;
    expect(t).toHaveTextContent(/educativo e interno/i);
    expect(t).toHaveTextContent(/únicamente/i);
    expect(t).toHaveTextContent(/@uchm\.com/);
    expect(t).toHaveTextContent(/Sanciones/);
  });

  it('Privacidad names Logto, the stored data, the provider linking rule and the audit trail', () => {
    render(<DocumentationScreen />);
    const p = document.getElementById('privacidad') as HTMLElement;
    expect(p).toHaveTextContent('Logto');
    expect(p).toHaveTextContent(/correo, alias/i);
    expect(p).toHaveTextContent(/nunca/i);
    expect(p).toHaveTextContent(/auditoría/i);
    expect(p).toHaveTextContent(/reportes de acceso/i);
  });

  it('Ayuda links the guide, the VPN summary, the recovery flow and the email-dispute report', () => {
    render(<DocumentationScreen />);
    const a = document.getElementById('ayuda') as HTMLElement;
    expect(within(a).getByRole('link', { name: /el inicio de la guía/i })).toHaveAttribute('href', '#ciberseguridad');
    expect(within(a).getByRole('link', { name: 'Recuperar mi cuenta' })).toHaveAttribute('href', '/forgot-password');
    expect(a).toHaveTextContent('.ovpn');
    expect(a).toHaveTextContent(/Contacta a soporte/);
    expect(a).toHaveTextContent(/Disputa de correo/);
  });
});

describe('/documentation — subir retos comunitarios', () => {
  it('sits right before Términos de uso and the index is numbered in order', () => {
    render(<DocumentationScreen />);
    const ids = DOC_INDEX.map((e) => e.id);
    expect(ids.indexOf('subir-retos')).toBe(ids.indexOf('terminos') - 1);
    const index = screen.getByRole('navigation', { name: 'Índice de la documentación' });
    const numbers = within(index).getAllByRole('link').map((a) => a.querySelector('span')?.textContent);
    expect(numbers).toEqual(ids.map((_, i) => String(i + 1).padStart(2, '0')));
  });

  it('offers the PDF as a direct download', () => {
    render(<DocumentationScreen />);
    const link = screen.getByRole('link', { name: /descargar el manual completo de cómo subir tus retos/i });
    expect(link).toHaveAttribute('href', '/docs/guia-retos-comunitarios.pdf');
    expect(link).toHaveAttribute('download');
  });

  it.each(['subir reto', 'comunidad', 'docker', 'manual', 'pdf'])('the search for «%s» finds the section', async (word) => {
    render(<DocumentationScreen />);
    await userEvent.type(screen.getByRole('searchbox'), word);
    const index = screen.getByRole('navigation', { name: 'Índice de la documentación' });
    expect(within(index).getAllByRole('link').map((a) => a.getAttribute('href'))).toContain('#subir-retos');
  });
});
