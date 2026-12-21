'use client';

import { ModuleTitle } from '@/components/ui/module-title';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import { AppHeader, AppSidebar, FIGMA, useShellNavigate, useShellUser } from '@/components/skill-tree/app-shell';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { canViewLoginReports } from '@/lib/roles';
import {
  ACCESS_REPORT_KINDS,
  ACCESS_REPORT_STATUSES,
  isContactKind,
  statusMeta,
  type AccessReport,
  type AccessReportStatus,
} from '@/lib/access-reports';


const dateFormat = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil' });
const when = (iso: string) => dateFormat.format(new Date(iso));

type Filter = AccessReportStatus | 'all';
/** Which kind of ticket the list shows: all of them, login problems («acceso») or «Contáctanos» messages. */
type KindFilter = 'all' | 'access' | 'contact';
const KIND_FILTERS: { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'Todos los tipos' },
  { id: 'access', label: 'Acceso' },
  { id: 'contact', label: 'Contacto' },
];

/**
 * /admin/accesos — login-problem reports and «Contáctanos» messages (both are rows of the same table, told apart by
 * their kind: `contact` is a general message, the others are access problems), a module of its own and private to administrators. It never shows
 * (nor loads anything) for anyone else: until the profile is known it shows nothing, and a person who is not
 * allowed is sent back to the map. The API enforces the same rule (/api/admin/* is administrators only), so
 * this check only decides what the interface shows. The rule itself lives in `lib/roles.ts`.
 */
export function AccessReportsScreen() {
  const { isAdmin, userInitial } = useShellUser();
  const navigate = useShellNavigate('admin');
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const authLoading = useAuth((s) => s.isLoading);
  const allowed = canViewLoginReports(user);

  const [items, setItems] = useState<AccessReport[] | null>(null);
  const [pending, setPending] = useState(0);
  const [filter, setFilter] = useState<Filter>('pending');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  // Not allowed: back to the map (nothing about this module is ever rendered).
  useEffect(() => {
    if (!authLoading && !allowed) router.replace('/mapa');
  }, [authLoading, allowed, router]);

  const load = useCallback(() => {
    api.admin.accessReports
      .list(filter === 'all' ? undefined : filter)
      .then((r) => {
        setItems(r.items);
        setPending(r.pending);
        setLoadError(null);
      })
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : 'No se pudieron cargar los reportes'));
  }, [filter]);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  async function mark(r: AccessReport, status: AccessReportStatus) {
    setBusyId(r.id);
    setActionError(null);
    try {
      await api.admin.accessReports.update(r.id, status, notes[r.id] ?? r.admin_note ?? '');
      load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'No se pudo actualizar el reporte');
    } finally {
      setBusyId(null);
    }
  }

  const counts = useMemo(() => ({ pending }), [pending]);
  const shown = useMemo(
    () => items?.filter((r) => kindFilter === 'all' || (kindFilter === 'contact') === isContactKind(r.kind)) ?? null,
    [items, kindFilter],
  );

  if (authLoading || !allowed) return null;

  return (
    <div className="relative flex h-screen flex-col overflow-hidden" style={{ background: FIGMA.base, color: '#fff' }}>
      <AppHeader userInitial={userInitial} />
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar active="admin" isAdmin={isAdmin} onNavigate={navigate} />

        <main className="ui-scale ui-scale-fixed min-h-0 min-w-0 flex-1 overflow-y-auto px-[1.4vw] pb-8 pt-2 font-terminal">
          <div className="flex flex-wrap items-center gap-6">
            <ModuleTitle>
              REPORTES DE ACCESO/CONTACTO
            </ModuleTitle>
            <span className="rounded-full px-4 py-1 text-[24px]" style={{ background: counts.pending ? '#FAC12E' : FIGMA.panel, color: counts.pending ? FIGMA.base : '#C8CBD3' }} data-testid="pending-count">
              {counts.pending} pendiente{counts.pending === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={load}
              className="ml-auto flex items-center gap-2 border-2 px-5 py-2 text-[24px] lowercase"
              style={{ borderColor: FIGMA.edge, color: '#C8CBD3' }}
            >
              <RefreshCw size={22} aria-hidden="true" /> actualizar
            </button>
          </div>
          <p className="mt-3 max-w-[1500px] text-[24px] leading-relaxed" style={{ color: '#C8CBD3' }}>
            Personas que no pueden entrar a su cuenta (ya existía una con su correo, perdieron su código de recuperación) y mensajes del formulario «Contáctanos» de la página principal y la documentación. Para restablecer una contraseña usa la consola de Logto, luego marca el reporte como resuelto; a un contacto responde por el correo o teléfono que dejó.
          </p>

          <div role="tablist" aria-label="filtrar por estado" className="mt-6 flex flex-wrap gap-3">
            {([{ id: 'all', label: 'Todos' }, ...ACCESS_REPORT_STATUSES] as { id: Filter; label: string }[]).map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className="rounded-full px-5 py-2 text-[24px] lowercase"
                style={{
                  background: filter === f.id ? FIGMA.accent : 'transparent',
                  color: filter === f.id ? FIGMA.base : '#C8CBD3',
                  border: filter === f.id ? 'none' : `2px solid ${FIGMA.edge}`,
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div role="group" aria-label="filtrar por tipo" className="mt-3 flex flex-wrap gap-3">
            {KIND_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={kindFilter === f.id}
                onClick={() => setKindFilter(f.id)}
                className="rounded-full px-5 py-2 text-[24px] lowercase"
                style={{
                  background: kindFilter === f.id ? FIGMA.panel : 'transparent',
                  color: kindFilter === f.id ? FIGMA.accent : '#C8CBD3',
                  border: `2px solid ${kindFilter === f.id ? FIGMA.accent : FIGMA.edge}`,
                }}
              >
                {f.label}
              </button>
            ))}
          </div>

          {(loadError || actionError) && (
            <p role="alert" className="mt-4 text-[24px]" style={{ color: '#ff6b6b' }}>{loadError ?? actionError}</p>
          )}

          <div className="mt-6 space-y-5">
            {items === null && !loadError && (
              <div className="flex items-center gap-3 text-[24px]" style={{ color: FIGMA.muted }}><Loader2 className="animate-spin" size={24} /> cargando…</div>
            )}
            {shown?.length === 0 && (
              <p className="py-10 text-center text-[26px]" style={{ color: FIGMA.muted }}>No hay reportes {filter === 'all' ? '' : `${statusMeta(filter).label.toLowerCase()}s `}por ahora.</p>
            )}
            {shown?.map((r) => {
              const st = statusMeta(r.status);
              const contact = isContactKind(r.kind);
              return (
                <article key={r.id} className="border-2 p-8" style={{ background: FIGMA.panel, borderColor: FIGMA.edge }} data-testid="access-report">
                  <div className="flex flex-wrap items-center gap-4">
                    {contact ? <Mail size={30} style={{ color: st.color }} aria-hidden="true" /> : <ShieldAlert size={30} style={{ color: st.color }} aria-hidden="true" />}
                    <h2 className="text-[30px] font-bold text-white">{ACCESS_REPORT_KINDS[r.kind]?.label ?? r.kind}</h2>
                    <span
                      className="rounded-full border-2 px-4 py-0.5 text-[22px]"
                      style={{ borderColor: contact ? FIGMA.accent : FIGMA.edge, color: contact ? FIGMA.accent : '#C8CBD3' }}
                      data-testid="report-type"
                    >
                      {contact ? 'contacto' : 'acceso'}
                    </span>
                    <span className="rounded-full px-4 py-0.5 text-[22px]" style={{ background: st.color, color: FIGMA.base }}>{st.label}</span>
                    <span className="ml-auto text-[22px]" style={{ color: FIGMA.muted }}>{when(r.created_at)}</span>
                  </div>

                  <dl className="mt-5 grid gap-x-10 gap-y-2 text-[24px] md:grid-cols-2">
                    {!contact && (
                      <>
                        <div><dt style={{ color: FIGMA.muted }}>correo afectado</dt><dd className="break-all text-white">{r.affected_email}</dd></div>
                        <div><dt style={{ color: FIGMA.muted }}>proveedor</dt><dd className="text-white">{r.provider ?? '—'}</dd></div>
                      </>
                    )}
                    <div><dt style={{ color: FIGMA.muted }}>correo de contacto</dt><dd className="break-all text-white">{r.contact_email ?? '—'}</dd></div>
                    <div><dt style={{ color: FIGMA.muted }}>teléfono de contacto</dt><dd className="text-white">{r.contact_phone ?? '—'}</dd></div>
                  </dl>

                  <p className="mt-5 whitespace-pre-wrap break-words text-[26px] leading-relaxed" style={{ color: '#E3E6EE' }}>{r.description}</p>

                  {r.reviewed_at && (
                    <p className="mt-3 text-[20px]" style={{ color: FIGMA.muted }}>última gestión: {when(r.reviewed_at)}</p>
                  )}

                  <label className="mt-5 block text-[22px]" style={{ color: FIGMA.muted }} htmlFor={`note-${r.id}`}>nota interna</label>
                  <textarea
                    id={`note-${r.id}`}
                    rows={2}
                    maxLength={1000}
                    value={notes[r.id] ?? r.admin_note ?? ''}
                    onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                    className="mt-1 w-full resize-none border-2 border-transparent px-4 py-3 text-[24px] text-white outline-none focus:border-[#9BE801]"
                    style={{ background: FIGMA.base }}
                    placeholder="qué hiciste / con quién hablaste"
                  />

                  <div className="mt-4 flex flex-wrap gap-3">
                    {ACCESS_REPORT_STATUSES.filter((s) => s.id !== r.status).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => void mark(r, s.id)}
                        className="border-2 px-5 py-2 text-[24px] lowercase transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
                        style={{ borderColor: s.color, color: s.color }}
                      >
                        marcar {s.label.toLowerCase()}
                      </button>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </main>
      </div>
    </div>
  );
}
