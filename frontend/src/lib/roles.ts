/**
 * Who may open what. Every role check of the interface lives HERE: pages and components ask a question
 * ("is this person staff?", "may they read the login reports?"), never compare a role string themselves.
 *
 * Three levels (Phase 13C): `user` (player), `moderador` (runs the administration module) and `admin` (top
 * level: everything a moderador does plus infrastructure and the login reports).
 *
 * It decides what the interface shows. The backend is the real barrier: /api/admin/* answers 401/403 to anyone
 * who is not staff, and /api/admin/access-reports to anyone who is not an admin, whatever the frontend does.
 */
export interface RoleSubject {
  role?: string | null;
}

/** Moderador or admin: sees the administration module (sidebar entry, users, tickets, events, audit...). */
export function isStaff(user: RoleSubject | null | undefined): boolean {
  return user?.role === 'moderador' || user?.role === 'admin';
}

/** Top level only: infrastructure and the login reports. */
export function isTopAdmin(user: RoleSubject | null | undefined): boolean {
  return user?.role === 'admin';
}

/** Reserved domain of the moderador identifiers (name@uchm.com): nobody can register with it. The backend is the
 *  barrier; this only gives instant feedback. */
export const STAFF_EMAIL_DOMAIN = '@uchm.com';

export function isStaffEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase().endsWith(STAFF_EMAIL_DOMAIN);
}

/** A moderador does not change the password from Settings: an admin does it (Logto / backend). */
export function canChangeOwnPassword(user: RoleSubject | null | undefined): boolean {
  return user?.role !== 'moderador';
}

/** A moderador links no Google/GitHub account. */
export function canLinkProviders(user: RoleSubject | null | undefined): boolean {
  return user?.role !== 'moderador';
}

/** Login-problem reports (/admin/accesos): admins only; never regular users or moderadores. */
export function canViewLoginReports(user: RoleSubject | null | undefined): boolean {
  return isTopAdmin(user);
}

/** Satisfaction surveys tab (admin module): admins only, like the login reports; moderadores and players never see it. */
export function canViewSurveys(user: RoleSubject | null | undefined): boolean {
  return isTopAdmin(user);
}

/** Official Foro posts: admins only (a moderador or a player reads, reacts and comments). */
export function canPublishOfficialPosts(user: RoleSubject | null | undefined): boolean {
  return isTopAdmin(user);
}
