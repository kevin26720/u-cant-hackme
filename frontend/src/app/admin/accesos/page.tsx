import { AccessReportsScreen } from '@/components/admin-access/access-reports-screen';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Reportes de acceso/contacto' };

/** Login-problem reports and «Contáctanos» messages: a private module for administrators (the screen and the API both check the role). */
export default function AccessReportsPage() {
  return <AccessReportsScreen />;
}
