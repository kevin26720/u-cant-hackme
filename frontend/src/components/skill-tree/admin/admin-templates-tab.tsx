'use client';

import { useEffect, useState } from 'react';
import { Flag as FlagIcon, Loader2, Power, PowerOff, Trash2, Users } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import type { LabTemplate } from '@/lib/types';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

const inputStyle = { border: '1px solid var(--st-border)', background: 'var(--st-bg-base)', color: 'var(--st-text-primary)' } as const;

/** What the delete warning modal says: the action cannot be undone, but earned points stay. Title and body. */
export const deleteTemplateTitle = (t: Pick<LabTemplate, 'name' | 'author'>): string =>
  `¿Eliminar el reto "${t.name}"${t.author ? ` (de ${t.author})` : ''}?`;
export const DELETE_TEMPLATE_DETAIL =
  'Se detendrán sus laboratorios en marcha y se borrarán sus ficheros. Los puntos que ya ganaron los jugadores se conservan. No se puede deshacer.';
export const deleteConfirmText = (t: Pick<LabTemplate, 'name' | 'author'>): string =>
  `${deleteTemplateTitle(t)}\n\n${DELETE_TEMPLATE_DETAIL}`;

/** Whether the "+ flag" action applies: only a template with no flag yet (one flag per template). */
export function needsFlag(t: Pick<LabTemplate, 'flags'>): boolean {
  return (t.flags?.length ?? 0) === 0;
}

/**
 * Every challenge that is not deleted (GET /admin/templates, disabled ones included), with the admin's
 * actions: add a flag, disable / enable (stays as set after a restart) and delete (logical delete that
 * keeps the points; asks for confirmation).
 */
export function AdminTemplatesTab() {
  const [templates, setTemplates] = useState<LabTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [addFlagFor, setAddFlagFor] = useState<string | null>(null);
  const [flagValue, setFlagValue] = useState('');
  const [flagPoints, setFlagPoints] = useState('100');
  // The challenge the delete warning modal is about (null: closed).
  const [pendingRemove, setPendingRemove] = useState<LabTemplate | null>(null);

  function load() {
    setLoading(true);
    api.admin
      .templates()
      .then(setTemplates)
      .catch((err) => setNotice({ ok: false, text: err instanceof ApiError ? err.message : 'No se pudo cargar la lista de retos.' }))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  async function run(id: string, action: () => Promise<string>) {
    setBusy(id);
    setNotice(null);
    try {
      setNotice({ ok: true, text: await action() });
      load();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof ApiError ? err.message : 'La acción falló.' });
    } finally {
      setBusy(null);
    }
  }

  const toggle = (t: LabTemplate) =>
    run(t.id, async () => {
      if (t.is_active) {
        await api.admin.disableTemplate(t.id);
        return `"${t.name}" deshabilitado: ya no aparece a los jugadores.`;
      }
      await api.admin.enableTemplate(t.id);
      return `"${t.name}" habilitado.`;
    });

  // One container for every player (only for stateless labs; Phase 2). Moved here from the old
  // /templates admin page, removed in Phase 8E.
  const toggleShared = (t: LabTemplate) =>
    run(t.id, async () => {
      const updated = await api.admin.updateTemplate(t.id, { shared: !t.shared });
      return updated.shared ? `"${t.name}" ahora es compartido (un contenedor para todos).` : `"${t.name}" vuelve a ser dedicado.`;
    });

  const remove = async (t: LabTemplate) => {
    if (busy) return;
    await run(t.id, async () => {
      const res = await api.admin.deleteTemplate(t.id);
      const stopped = res.stopped_instances ? `, ${res.stopped_instances} laboratorio(s) detenido(s)` : '';
      return `"${t.name}" eliminado${stopped}.`;
    });
    setPendingRemove(null);
  };

  async function handleAddFlag(e: React.FormEvent) {
    e.preventDefault();
    if (!addFlagFor) return;
    const id = addFlagFor;
    await run(id, async () => {
      await api.admin.createFlag(id, flagValue, parseInt(flagPoints, 10));
      setAddFlagFor(null);
      setFlagValue('');
      setFlagPoints('100');
      return 'flag añadida.';
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto font-terminal">
      <h3 className="text-xs font-semibold uppercase tracking-widest" style={{ color: 'var(--st-text-secondary)' }}>
        retos ({templates.length}){loading && <Loader2 size={12} className="ml-2 inline animate-spin" />}
      </h3>
      {notice && (
        <p className="text-xs" style={{ color: notice.ok ? 'var(--st-accent)' : 'var(--st-color-critical)' }}>{notice.text}</p>
      )}
      <div className="space-y-2">
        {templates.map((t) => (
          <div key={t.id} className="border" style={{ borderColor: 'var(--st-border)', background: 'var(--st-bg-base)', opacity: t.is_active ? 1 : 0.6 }}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold" style={{ color: 'var(--st-text-primary)' }}>
                  {t.name}
                  {!t.is_active && (
                    <span className="ml-2 text-[10px] uppercase tracking-widest" style={{ color: 'var(--st-color-warning)' }}>deshabilitado</span>
                  )}
                </p>
                <p className="truncate font-mono text-xs" style={{ color: 'var(--st-text-secondary)' }}>
                  {t.docker_image} · {t.difficulty} · {t.flags?.length || 0} flag(s){t.author ? ` · por ${t.author}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {/* Only for a template without a flag (e.g. a machine upload): a template has one flag,
                    and the backend refuses a second (it would be another answer worth points). */}
                {needsFlag(t) && (
                  <button type="button" onClick={() => setAddFlagFor(addFlagFor === t.id ? null : t.id)} disabled={busy === t.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold lowercase tracking-wide disabled:opacity-50"
                    style={{ border: '1px solid var(--st-accent)', color: 'var(--st-accent)' }}>
                    <FlagIcon size={12} />
                    + flag
                  </button>
                )}
                {t.delivery_mode !== 'download' && (
                  <button type="button" onClick={() => void toggleShared(t)} disabled={busy === t.id}
                    aria-label={t.shared ? `hacer dedicado ${t.name}` : `compartir ${t.name}`}
                    title="compartido: un solo contenedor para todos los jugadores (solo retos sin estado)"
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold lowercase tracking-wide disabled:opacity-50"
                    style={{ border: '1px solid var(--st-border)', color: t.shared ? 'var(--st-accent)' : 'var(--st-text-secondary)' }}>
                    <Users size={12} />
                    {t.shared ? 'compartido' : 'dedicado'}
                  </button>
                )}
                <button type="button" onClick={() => void toggle(t)} disabled={busy === t.id}
                  aria-label={t.is_active ? `deshabilitar ${t.name}` : `habilitar ${t.name}`}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold lowercase tracking-wide disabled:opacity-50"
                  style={{ border: '1px solid var(--st-border)', color: 'var(--st-text-secondary)' }}>
                  {t.is_active ? <PowerOff size={12} /> : <Power size={12} />}
                  {t.is_active ? 'deshabilitar' : 'habilitar'}
                </button>
                <button type="button" onClick={() => setPendingRemove(t)} disabled={busy === t.id} aria-label={`eliminar ${t.name}`}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold lowercase tracking-wide disabled:opacity-50"
                  style={{ border: '1px solid var(--st-color-critical)', color: 'var(--st-color-critical)' }}>
                  {busy === t.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                  eliminar
                </button>
              </div>
            </div>
            {addFlagFor === t.id && (
              <form onSubmit={handleAddFlag} className="flex items-center gap-2 border-t px-4 py-2.5" style={{ borderColor: 'var(--st-border)' }}>
                <input type="text" value={flagValue} onChange={(e) => setFlagValue(e.target.value)} placeholder="CTF{...}" required
                  className="flex-1 px-2 py-1.5 font-mono text-xs outline-none" style={inputStyle} />
                <input type="number" value={flagPoints} onChange={(e) => setFlagPoints(e.target.value)} min="1" className="w-20 px-2 py-1.5 text-xs outline-none" style={inputStyle} />
                <button type="submit" disabled={busy === t.id} className="px-3 py-1.5 text-xs font-semibold lowercase disabled:opacity-60" style={{ background: 'var(--st-accent)', color: 'var(--st-bg-base)' }}>
                  guardar
                </button>
              </form>
            )}
          </div>
        ))}
      </div>
      {pendingRemove && (
        <ConfirmDialog
          title={deleteTemplateTitle(pendingRemove)}
          confirmLabel="Eliminar"
          busy={busy === pendingRemove.id}
          onCancel={() => setPendingRemove(null)}
          onConfirm={() => void remove(pendingRemove)}
        >
          {DELETE_TEMPLATE_DETAIL}
        </ConfirmDialog>
      )}
    </div>
  );
}
