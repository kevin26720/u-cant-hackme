'use client';

import { useEffect, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';

const ACCENT = '#9BE801';

/** Where "ya lo vi" is remembered, per account, on this browser. */
export const surveyIntroKey = (userId: string) => `survey-intro:${userId}`;

/**
 * A discreet, one-time note on the map: the feedback players give after solving official challenges is what
 * improves the platform. It is not a modal and holds no celebration slot; closing it is remembered per account.
 */
export function SurveyIntroBanner() {
  const user = useAuth((s) => s.user);
  const userId = user?.id;
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!userId) return setShow(false);
    try {
      setShow(localStorage.getItem(surveyIntroKey(userId)) !== '1');
    } catch {
      setShow(false);
    }
  }, [userId]);

  if (!show || !userId) return null;
  return (
    <div
      role="note"
      data-testid="survey-intro"
      className="flex items-start gap-3 rounded-lg border px-4 py-2.5"
      style={{ background: 'rgba(155,232,1,0.07)', borderColor: 'rgba(155,232,1,0.3)' }}
    >
      <MessageSquare size={18} className="mt-0.5 shrink-0" style={{ color: ACCENT }} aria-hidden="true" />
      <p className="flex-1 text-[13px] leading-snug lowercase" style={{ color: 'var(--st-text-primary)' }}>
        tu opinión importa: al resolver un reto oficial te preguntaremos qué tal estuvo (1 minuto, y puedes omitirla). con eso mejoramos la calidad de los retos.
      </p>
      <button
        type="button"
        aria-label="cerrar aviso"
        onClick={() => {
          try {
            localStorage.setItem(surveyIntroKey(userId), '1');
          } catch {
            // private mode: it simply shows again next time
          }
          setShow(false);
        }}
        className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
      >
        <X size={14} />
      </button>
    </div>
  );
}
