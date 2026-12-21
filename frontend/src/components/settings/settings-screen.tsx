'use client';

import { ModuleTitle } from '@/components/ui/module-title';
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { AppHeader, AppSidebar, FIGMA, useShellNavigate, useShellUser } from '@/components/skill-tree/app-shell';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { osPrefersReducedMotion } from '@/lib/reduced-motion';
import { ReportButton } from '@/components/support/report-button';
import { TicketHistoryButton } from '@/components/support/history-button';
import { SecuritySection } from './security-section';


/** On/off switch (role="switch"), the platform's lime accent when on. */
function Switch({
  checked,
  disabled,
  onChange,
  labelledBy,
  describedBy,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  labelledBy: string;
  describedBy: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative h-14 w-[104px] shrink-0 rounded-full border-2 transition-colors disabled:cursor-wait disabled:opacity-60"
      style={{ background: checked ? FIGMA.accent : FIGMA.base, borderColor: checked ? FIGMA.accent : FIGMA.muted }}
    >
      <span
        aria-hidden="true"
        className="absolute top-1/2 h-10 w-10 -translate-y-1/2 rounded-full transition-[left]"
        style={{ left: checked ? 56 : 6, background: checked ? FIGMA.base : FIGMA.muted }}
      />
    </button>
  );
}

/**
 * /ajustes (Phase 9B). First setting: "menos animaciones", kept in the account (PATCH
 * /auth/me/settings). MotionProvider applies it to the whole platform as soon as the store has the
 * updated profile. Sizes are on the 1920 px artboard like the other screens: <main> is scaled by
 * --ui-scale (Phase 9C, globals.css), 0.5 on wide screens.
 */
export function SettingsScreen() {
  const { isAdmin, userInitial } = useShellUser();
  const navigate = useShellNavigate('ajustes');
  const user = useAuth((s) => s.user);
  const isLoading = useAuth((s) => s.isLoading);
  const setUser = useAuth((s) => s.setUser);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // Read after mounting: the server has no OS preference to render with.
  const [osReduces, setOsReduces] = useState(false);
  useEffect(() => setOsReduces(osPrefersReducedMotion()), []);

  async function toggleReduceMotion(next: boolean) {
    if (!user) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const profile = await api.auth.updateSettings({ reduce_motion: next });
      setUser({ ...user, ...profile });
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo guardar el ajuste.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative flex h-screen flex-col overflow-hidden" style={{ background: FIGMA.base, color: '#fff' }}>
      <AppHeader userInitial={userInitial} />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar active="ajustes" isAdmin={isAdmin} onNavigate={navigate} />

        <main className="ui-scale ui-scale-fixed min-h-0 min-w-0 flex-1 overflow-y-auto px-[1.4vw] pb-8 pt-2">
          <ModuleTitle>
            AJUSTES
            </ModuleTitle>

          <section
            aria-labelledby="ajustes-reduce-motion"
            className="mt-8 max-w-[1800px] border-2 p-10 font-terminal"
            style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}
          >
            <div className="flex items-start justify-between gap-12">
              <div className="space-y-4">
                <h2 id="ajustes-reduce-motion" className="text-[36px] font-bold lowercase" style={{ color: '#fff' }}>
                  menos animaciones
                </h2>
                <p id="ajustes-reduce-motion-desc" className="text-[28px] leading-relaxed" style={{ color: '#C8CBD3' }}>
                  Quita las luces que recorren las ramas del árbol, el cursor verde que parpadea, la escritura
                  animada de las descripciones (el texto aparece entero) y el resto de animaciones decorativas.
                  Se guarda en tu cuenta, así que se aplica en cualquier navegador donde inicies sesión.
                </p>
                {osReduces && (
                  <p className="text-[24px]" style={{ color: FIGMA.accent }} data-testid="os-reduce-motion">
                    Tu sistema operativo ya pide reducir el movimiento: la plataforma lo respeta siempre, con
                    este ajuste encendido o apagado.
                  </p>
                )}
              </div>
              <Switch
                checked={!!user?.reduce_motion}
                disabled={!user || saving}
                onChange={toggleReduceMotion}
                labelledBy="ajustes-reduce-motion"
                describedBy="ajustes-reduce-motion-desc"
              />
            </div>
            <div className="mt-6 min-h-[2.5rem] text-[24px]" aria-live="polite">
              {!user && !isLoading && <span style={{ color: FIGMA.muted }}>Inicia sesión para cambiar tus ajustes.</span>}
              {saving && <span style={{ color: FIGMA.muted }}>guardando…</span>}
              {saved && !saving && <span style={{ color: FIGMA.accent }}>guardado.</span>}
              {error && <span style={{ color: '#ff6b6b' }}>{error}</span>}
            </div>
          </section>

          <section
            aria-labelledby="ajustes-documentacion"
            className="mt-8 max-w-[1800px] border-2 p-10 font-terminal"
            style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}
          >
            <div className="flex items-start justify-between gap-12">
              <div className="space-y-4">
                <h2 id="ajustes-documentacion" className="text-[36px] font-bold lowercase" style={{ color: '#fff' }}>
                  documentación y ayuda
                </h2>
                <p className="text-[28px] leading-relaxed" style={{ color: '#C8CBD3' }}>
                  ¿Primera vez en la plataforma? La guía explica qué es un laboratorio, cómo se resuelve un reto, cómo
                  conectarte por VPN y qué hace cada módulo, con ejemplos de la propia aplicación.
                </p>
              </div>
              <div className="shrink-0 pt-2">
                <Link
                  href="/documentation"
                  data-testid="ajustes-documentation-link"
                  className="inline-block rounded-full border-2 px-8 py-3 text-[28px] font-bold transition-colors hover:bg-[#9BE801]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
                  style={{ borderColor: FIGMA.accent, color: FIGMA.accent }}
                >
                  abrir la documentación
                </Link>
              </div>
            </div>
          </section>

          {/* useSearchParams (result of linking a provider) needs its own Suspense boundary. */}
          <Suspense fallback={null}>
            <SecuritySection />
          </Suspense>

          <section
            aria-labelledby="ajustes-soporte"
            className="mt-8 max-w-[1800px] border-2 p-10 font-terminal"
            style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}
          >
            <div className="flex items-start justify-between gap-12">
              <div className="space-y-4">
                <h2 id="ajustes-soporte" className="text-[36px] font-bold lowercase" style={{ color: '#fff' }}>
                  soporte
                </h2>
                <p className="text-[28px] leading-relaxed" style={{ color: '#C8CBD3' }}>
                  ¿Algo no funciona con tu cuenta, un ajuste o la plataforma? Cuéntanoslo y el equipo lo revisará.
                  Para problemas de un reto, los eventos, el ranking o las recompensas, usa el enlace
                  «reportar» de esa pantalla: así llega con su contexto.
                </p>
              </div>
              <div className="shrink-0 pt-2">
                <ReportButton
                  variant="solid"
                  label="reportar un problema"
                  className="!text-[28px]"
                  context={{ module: 'ajustes', moduleLabel: 'Ajustes' }}
                />
              </div>
            </div>
            {/* Bottom-right corner of the card: the player's ticket history (answers from the team). */}
            <div className="mt-8 flex justify-end">
              <TicketHistoryButton className="!text-[28px]" />
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
