import { Download, PackageOpen } from 'lucide-react';
import { FIGMA } from '@/components/skill-tree/app-shell';
import { Panel, Section, Strong } from './doc-ui';

/** Public path of the creators' manual (the PDF lives in public/docs). */
export const COMMUNITY_GUIDE_PDF = '/docs/guia-retos-comunitarios.pdf';

/**
 * «Subir retos comunitarios»: a short pointer to the official manual for challenge creators. The long guide is a
 * downloadable PDF, so this page only says what it covers and offers the download.
 */
export function CommunitySection() {
  return (
    <Section id="subir-retos" title="Subir retos comunitarios">
      <p>
        Además de resolver retos, puedes crear los tuyos y publicarlos en la pestaña <Strong>comunidad</Strong>. La guía oficial para
        creadores explica cómo preparar un reto (los archivos del paquete, el contenedor <Strong>Docker</Strong> y la flag), cómo
        empaquetarlo en un ZIP y qué reglas debe cumplir.
      </p>
      <p>
        También detalla la revisión que se hace antes de publicar, los límites de subida, los errores más frecuentes y ejemplos completos
        por categoría. Para subir un reto necesitas haber iniciado sesión y tener 300 puntos o 3 retos resueltos.
      </p>
      <Panel className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <PackageOpen size={22} className="mt-0.5 shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
          <p>
            Manual del creador de retos
            <span className="block text-sm" style={{ color: FIGMA.muted }}>
              Archivo PDF · 35 páginas · se descarga directamente
            </span>
          </p>
        </div>
        <a
          href={COMMUNITY_GUIDE_PDF}
          download="guia-retos-comunitarios.pdf"
          className="inline-flex items-center gap-2 rounded-full px-5 py-2.5 font-terminal text-sm font-bold text-black transition-[filter,transform] hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          style={{ background: FIGMA.accent, boxShadow: '0 0 16px rgba(155,232,1,0.35)' }}
        >
          <Download size={18} aria-hidden="true" />
          Descargar el manual completo de cómo subir tus retos
          <span className="rounded border border-black/40 px-1.5 text-xs">.pdf</span>
        </a>
      </Panel>
    </Section>
  );
}
