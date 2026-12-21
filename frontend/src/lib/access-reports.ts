/** Login-problem reports: what a person sends without a session and what administrators read. */

/** Why the person writes. Each kind is attended differently by support. */
export type AccessReportKind = 'linked_account_email' | 'lost_recovery_code' | 'contact';

/** The kinds that report a login problem; `contact` is a general message from the «Contáctanos» form. */
export const isContactKind = (k: AccessReportKind) => k === 'contact';

export type AccessReportProvider = 'google' | 'github';

/** Where an administrator has got with a report. */
export type AccessReportStatus = 'pending' | 'reviewing' | 'resolved' | 'dismissed';

export const ACCESS_REPORT_KINDS: Record<AccessReportKind, { label: string; title: string; intro: string }> = {
  linked_account_email: {
    label: 'Cuenta ya existente con mi correo',
    title: '¿No creaste tú una cuenta con este correo?',
    intro:
      'Entraste con un proveedor, pero ya existe una cuenta con ese correo creada con contraseña y no la reconoces. Cuéntanos qué pasó y soporte la revisará.',
  },
  lost_recovery_code: {
    label: 'Perdí mi código de recuperación',
    title: 'Pedir ayuda para recuperar mi cuenta',
    intro:
      'Si perdiste tu código de recuperación, un administrador puede restablecer tu contraseña después de comprobar que la cuenta es tuya. Déjanos cómo contactarte.',
  },
  contact: {
    label: 'Contacto',
    title: 'Contáctanos',
    intro: 'Escríbenos tu consulta o problema y déjanos un correo para responderte. El equipo la recibe como un ticket y te contesta por ese contacto.',
  },
};

export const ACCESS_REPORT_STATUSES: { id: AccessReportStatus; label: string; color: string }[] = [
  { id: 'pending', label: 'Pendiente', color: '#FAC12E' },
  { id: 'reviewing', label: 'En revisión', color: '#4DA3FF' },
  { id: 'resolved', label: 'Resuelto', color: '#9BE801' },
  { id: 'dismissed', label: 'Descartado', color: '#8B93A7' },
];

export const statusMeta = (s: AccessReportStatus) => ACCESS_REPORT_STATUSES.find((x) => x.id === s) ?? ACCESS_REPORT_STATUSES[0];

export const DESCRIPTION_MIN = 10;
export const DESCRIPTION_MAX = 1000;

/** What the form collects. */
export interface AccessReportInput {
  kind: AccessReportKind;
  /** E-mail of the account the person cannot enter (not asked in a `contact` message). */
  affectedEmail: string;
  provider?: AccessReportProvider;
  description: string;
  /** At least one of the two contacts is required. */
  contactEmail: string;
  contactPhone: string;
}

/** Body of POST /auth/access-reports (the backend's names). */
export interface AccessReportPayload {
  kind: AccessReportKind;
  affected_email?: string;
  provider?: AccessReportProvider;
  description: string;
  contact_email?: string;
  contact_phone?: string;
}

/** A row of GET /admin/access-reports. */
export interface AccessReport {
  id: string;
  kind: AccessReportKind;
  affected_email: string;
  provider: AccessReportProvider | null;
  description: string;
  contact_email: string | null;
  contact_phone: string | null;
  status: AccessReportStatus;
  admin_note: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export type AccessReportErrors = Partial<Record<'affectedEmail' | 'description' | 'contact' | 'contactEmail' | 'contactPhone', string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9][0-9 ()-]{5,18}[0-9]$/;

/** The same rules the backend applies, so the person finds out before sending. */
export function validateAccessReport(input: AccessReportInput): AccessReportErrors {
  const errors: AccessReportErrors = {};
  const contact = isContactKind(input.kind);
  if (!contact && !EMAIL.test(input.affectedEmail.trim())) errors.affectedEmail = 'Escribe el correo de la cuenta afectada.';
  const description = input.description.trim();
  if (description.length < DESCRIPTION_MIN) {
    errors.description = contact
      ? `Cuéntanos tu consulta (mínimo ${DESCRIPTION_MIN} caracteres).`
      : `Cuéntanos un poco más (mínimo ${DESCRIPTION_MIN} caracteres).`;
  }
  const mail = input.contactEmail.trim();
  const phone = input.contactPhone.trim();
  // Contact message: the e-mail is how support answers (required), the phone is optional.
  if (contact && !mail) errors.contactEmail = 'Escribe un correo para que podamos responderte.';
  if (!contact && !mail && !phone) errors.contact = 'Deja un correo o un teléfono para que soporte pueda responderte.';
  if (mail && !EMAIL.test(mail)) errors.contactEmail = 'El correo de contacto no parece válido.';
  if (phone && !PHONE.test(phone)) errors.contactPhone = 'El teléfono no es válido (solo números, espacios, + y guiones).';
  return errors;
}

export function toPayload(input: AccessReportInput): AccessReportPayload {
  return {
    kind: input.kind,
    ...(isContactKind(input.kind) ? {} : { affected_email: input.affectedEmail.trim() }),
    ...(input.provider ? { provider: input.provider } : {}),
    description: input.description.trim(),
    ...(input.contactEmail.trim() ? { contact_email: input.contactEmail.trim() } : {}),
    ...(input.contactPhone.trim() ? { contact_phone: input.contactPhone.trim() } : {}),
  };
}
