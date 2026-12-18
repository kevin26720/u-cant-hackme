/** The areas of the audit trail, in the order of the filter. */
export const AUDIT_MODULES = [
  { id: 'retos', label: 'retos' },
  { id: 'eventos', label: 'eventos' },
  { id: 'comunidad', label: 'comunidad' },
  { id: 'recompensas', label: 'recompensas' },
  { id: 'ajustes', label: 'ajustes' },
  { id: 'soporte', label: 'soporte' },
  { id: 'admin', label: 'admin' },
] as const;

/** What each recorded action means, in plain Spanish. Unknown actions are shown as they are. */
const ACTION_LABELS: Record<string, string> = {
  'retos.start': 'inició un reto',
  'retos.stop': 'detuvo un reto',
  'retos.hint': 'pidió una pista',
  'retos.flag_submit': 'envió una flag',
  'retos.upload_metadata': 'analizó archivos de un reto',
  'retos.upload': 'subió un reto a revisión',
  'retos.koth_claim': 'reclamó una arena KotH',
  'retos.koth_release': 'liberó una arena KotH',
  'retos.koth_verify': 'verificó una flag de KotH',
  'retos.vpn_generate': 'generó su acceso VPN',
  'retos.notes_create': 'creó una nota en la bitácora',
  'retos.notes_update': 'editó una nota de la bitácora',
  'retos.notes_delete': 'borró una nota de la bitácora',
  'community.delete': 'eliminó un reto propio',
  'eventos.task_claim': 'recogió la recompensa de una tarea',
  'eventos.claim_all': 'recogió todas las recompensas',
  'comunidad.post_create': 'publicó en la comunidad',
  'comunidad.comment': 'comentó una publicación',
  'comunidad.like': 'dio me gusta',
  'comunidad.unlike': 'quitó su me gusta',
  'comunidad.react': 'reaccionó a una publicación',
  'comunidad.unreact': 'quitó una reacción',
  'comunidad.post_image': 'añadió una imagen a su publicación',
  'recompensas.chest_redeem': 'canjeó un cofre',
  'recompensas.chest_open': 'abrió un cofre',
  'recompensas.equip': 'cambió su personalización',
  'recompensas.checkout': 'inició una compra',
  'recompensas.checkout_confirm': 'confirmó una compra',
  'ajustes.update': 'cambió sus ajustes',
  'soporte.ticket_create': 'abrió un ticket de soporte',
  'soporte.priority': 'cambió la prioridad de un ticket',
  'soporte.status': 'cerró o reabrió un ticket',
  'soporte.assign': 'asignó un ticket',
  'soporte.reply': 'respondió un ticket',
  'soporte.note': 'añadió una nota interna a un ticket',
  'admin.event_create': 'creó un evento',
  'admin.event_update': 'editó un evento',
  'admin.event_delete': 'eliminó un evento',
  'admin.template_create': 'creó un reto',
  'admin.template_upload': 'subió un reto a revisión',
  'admin.template_metadata': 'analizó archivos de un reto',
  'admin.template_upload_machine': 'subió una máquina',
  'admin.instance_destroy': 'destruyó una instancia',
  'admin.user_toggle': 'activó/desactivó un usuario',
  'admin.user_enable': 'activó un usuario',
  'admin.user_disable': 'desactivó un usuario',
  'admin.user_delete': 'eliminó un usuario y su actividad',
  'admin.access_report': 'atendió un reporte de acceso',
  'ajustes.password_change': 'cambió su contraseña',
  'ajustes.recovery_code': 'generó un código de recuperación',
  'ajustes.link_start': 'empezó a vincular un proveedor',
  'auth.password_reset': 'restableció su contraseña con el código de recuperación',
  'auth.password_reset_failed': 'falló al restablecer una contraseña (código incorrecto)',
  'admin.flag_create': 'añadió una flag a un reto',
  'admin.generate': 'generó un reto con IA',
  'admin.generate_chat': 'usó el chat del generador',
  'admin.koth_arena_create': 'creó una arena KotH',
  'admin.news_refresh': 'refrescó las noticias',
  'admin.post': 'intentó una acción de administración',
  'admin.patch': 'intentó una acción de administración',
  'admin.put': 'intentó una acción de administración',
  'admin.delete': 'intentó una acción de administración',
  'template.enable': 'habilitó un reto',
  'template.disable': 'deshabilitó un reto',
  'template.update': 'modificó un reto',
  'template.delete': 'eliminó un reto',
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

/** The area of a row: the server's `module`, or the one its action name starts with (older rows have none). */
export function moduleOf(row: { module?: string | null; action: string }): string {
  if (row.module) return row.module;
  const head = row.action.split('.')[0];
  if (head === 'template') return 'admin';
  if (head === 'community') return 'retos';
  return head;
}

/** How the request ended: ok, refused (403) or failed. Rows written before the status existed count as ok. */
export function outcomeOf(status: number | null | undefined): 'ok' | 'denied' | 'failed' {
  if (status == null || status < 400) return 'ok';
  return status === 403 ? 'denied' : 'failed';
}
