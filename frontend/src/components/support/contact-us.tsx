'use client';

import { useState } from 'react';
import { AccessReportModal } from './access-report-modal';

/**
 * «Contáctanos»: a button that opens the contact dialog (the access-report dialog in its `contact` kind). It needs
 * no session, so it works on the public pages (landing and documentation). What it sends becomes a ticket that
 * administrators read in «Reportes de acceso/contacto», marked «Contacto». The look is given by the caller.
 */
export function ContactUs({ className, children = 'Contáctanos' }: { className?: string; children?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={className} data-testid="contact-us">
        {children}
      </button>
      {open && <AccessReportModal kind="contact" onClose={() => setOpen(false)} />}
    </>
  );
}
