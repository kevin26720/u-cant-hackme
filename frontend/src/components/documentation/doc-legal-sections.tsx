import Link from 'next/link';
import { LifeBuoy, Mail, ScrollText, ShieldAlert } from 'lucide-react';
import { BRAND_NAME } from '@/lib/brand';
import { ContactUs } from '@/components/support/contact-us';
import { FIGMA } from '@/components/skill-tree/app-shell';
import { Bullets, Panel, Section, Strong, SubTitle } from './doc-ui';

/**
 * Terms, privacy and help of the platform, reached from the "Términos · Privacidad · Ayuda" links of /login and /register
 * (components/auth/legal-links.tsx → /documentation#terminos, #privacidad, #ayuda). Written for what this is: an internal
 * educational CTF range of the university (EPN) on a private server, not a public service. It only states what the
 * platform does today; if the institution has its own regulations, they prevail over this text.
 */
export function LegalSections() {
  return (
    <>
      <Section id="terminos" title="Términos de uso">
        <p>
          <Strong>{BRAND_NAME}</Strong> es un laboratorio de ciberseguridad de uso <Strong>educativo e interno</Strong>, alojado en un servidor
          privado de la universidad (EPN). Al registrarte o iniciar sesión aceptas estas reglas.
        </p>
        <SubTitle>Alcance permitido</SubTitle>
        <Bullets
          items={[
            <>
              Puedes atacar <Strong>únicamente</Strong> los laboratorios y las direcciones IP que la plataforma te asigna al iniciar un reto, y solo
              mientras estén activos.
            </>,
            <>Debes usar tu propio perfil VPN personal. No lo compartas ni lo prestes: cualquier acción hecha con él se atribuye a tu cuenta.</>,
            <>Las técnicas que practicas aquí son solo para este entorno. Aplicarlas contra otros sistemas, de la universidad o externos, sin autorización expresa es ilegal.</>,
          ]}
        />
        <SubTitle>Conductas prohibidas</SubTitle>
        <Bullets
          items={[
            <>Atacar la plataforma misma (el sitio, el servicio de identidad, la base de datos o la red de la VPN) o a otros jugadores.</>,
            <>Escanear o lanzar tráfico hacia redes, equipos o direcciones que no sean tus laboratorios asignados.</>,
            <>Saturar los recursos compartidos, burlar los límites de la plataforma o abrir varias cuentas para obtener ventaja.</>,
            <>Difundir flags, soluciones o accesos de retos oficiales mientras se usen en un evento o competencia.</>,
            <>Subir retos comunitarios con contenido malicioso real o que pretendan salir del laboratorio.</>,
          ]}
        />
        <SubTitle>Convivencia y cuentas</SubTitle>
        <Bullets
          items={[
            <>Trata con respeto a los demás en el foro y en los reportes. Tu alias es público en el ranking y en la comunidad.</>,
            <>
              Cada persona tiene una cuenta. El dominio de correo <Strong>@uchm.com</Strong> está reservado al personal de la plataforma y no se puede
              usar para registrarse.
            </>,
          ]}
        />
        <Panel className="flex items-start gap-3">
          <ShieldAlert size={22} className="mt-0.5 shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
          <p>
            <Strong>Sanciones.</Strong> El incumplimiento de estas reglas puede llevar a la suspensión temporal o a la eliminación de la cuenta, y a la
            revocación del acceso VPN. Los casos graves se comunican a las autoridades
            académicas, que pueden aplicar además lo que establezcan los reglamentos de la institución.
          </p>
        </Panel>
      </Section>

      <Section id="privacidad" title="Privacidad y datos">
        <p>
          La plataforma guarda solo lo necesario para que funcione, se usa dentro de la institución y no se comparte con terceros ni se usa con fines
          comerciales.
        </p>
        <SubTitle>Identidad</SubTitle>
        <p>
          El inicio de sesión lo gestiona un servicio de identidad propio (<Strong>Logto</Strong>), instalado en el mismo servidor. Las contraseñas no
          se guardan en texto plano y la plataforma no envía correos electrónicos: por eso la recuperación de contraseña usa un código de un solo uso.
        </p>
        <SubTitle>Qué datos se almacenan</SubTitle>
        <Bullets
          items={[
            <>
              <Strong>Cuenta:</Strong> correo, alias (nickname), rol (<code className="text-white">user</code>, <code className="text-white">moderador</code> o{' '}
              <code className="text-white">admin</code>) y si la cuenta está activa.
            </>,
            <>
              <Strong>Progreso:</Strong> retos resueltos, puntos, pistas usadas, recompensas, cosméticos equipados y tus respuestas a las encuestas.
            </>,
            <>
              <Strong>Sesión:</Strong> el estado de tu sesión y, si te conectas, tu actividad reciente en la plataforma.
            </>,
            <>
              <Strong>Ajustes y soporte:</Strong> tus preferencias (por ejemplo, menos animaciones) y los tickets o reportes que envíes, con los datos de
              contacto que escribas en ellos.
            </>,
          ]}
        />
        <SubTitle>Google y GitHub</SubTitle>
        <Bullets
          items={[
            <>Si entras con un proveedor, recibimos de él tu correo verificado y tu identificador de cuenta. No accedemos a tus repositorios ni a tu contenido.</>,
            <>
              Una cuenta creada con contraseña <Strong>nunca</Strong> se vincula sola a un proveedor, aunque el correo coincida. Para vincularlo debes iniciar
              sesión con tu contraseña y hacerlo desde Ajustes.
            </>,
            <>Si al entrar con un proveedor ya existía una cuenta con ese correo y no la reconoces, puedes avisar a soporte desde el mismo aviso.</>,
          ]}
        />
        <SubTitle>Trazabilidad</SubTitle>
        <p>
          Para proteger a la plataforma y a sus usuarios, el equipo de administración puede consultar el <Strong>registro de auditoría</Strong> de las
          acciones relevantes (altas, bajas, cambios de estado de cuentas, laboratorios detenidos), las sesiones VPN activas y los{' '}
          <Strong>reportes de acceso</Strong> que se envían desde el inicio de sesión. Solo el personal autorizado tiene acceso a esas vistas.
        </p>
      </Section>

      <Section id="ayuda" title="Ayuda y soporte">
        <p>
          Esta documentación es la guía principal: explica qué es un laboratorio, cómo se resuelve un reto y qué hace cada módulo. Empieza por{' '}
          <Link href="#ciberseguridad" className="font-bold underline underline-offset-4" style={{ color: FIGMA.accent }}>
            el inicio de la guía
          </Link>
          .
        </p>
        <Panel>
          <SubTitle>Conexión VPN en resumen</SubTitle>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 marker:font-bold marker:text-[#9BE801]">
            <li>Abre un reto, pulsa el botón de VPN y descarga tu certificado (archivo <code className="text-white">.ovpn</code>).</li>
            <li>Conéctate con tu cliente OpenVPN (protocolo TCP) y espera a que el indicador muestre ONLINE.</li>
            <li>Inicia el reto y ataca la dirección de su laboratorio por el túnel.</li>
          </ol>
          <p className="mt-3 text-sm">
            El detalle está en{' '}
            <Link href="#vpn" className="font-bold underline underline-offset-4" style={{ color: FIGMA.accent }}>
              Conexión OpenVPN
            </Link>
            .
          </p>
        </Panel>
        <SubTitle>Si no puedes entrar</SubTitle>
        <Bullets
          items={[
            <>
              <Strong>Olvidaste tu contraseña:</Strong> usa «¿Olvidaste tu contraseña?» en el inicio de sesión y escribe tu código de recuperación, el que
              se te mostró una sola vez al crear la cuenta.
            </>,
            <>
              <Strong>Perdiste el código:</Strong> desde esa misma pantalla puedes pedir ayuda. Un administrador restablece tu contraseña después de
              comprobar que la cuenta es tuya.
            </>,
            <>
              <Strong>Disputa de correo:</Strong> si entras con Google o GitHub y aparece un aviso de que ya existe una cuenta con ese correo que no
              reconoces, usa «Contacta a soporte» en ese aviso. El reporte llega al equipo con el correo afectado y tu contacto.
            </>,
          ]}
        />
        <SubTitle>Si ya estás dentro</SubTitle>
        <p>
          Usa el enlace «reportar» de cada pantalla: envía el problema con su contexto. Tus tickets y las respuestas del equipo están en el historial de
          Ajustes. Más detalle en{' '}
          <Link href="#soporte" className="font-bold underline underline-offset-4" style={{ color: FIGMA.accent }}>
            Soporte y tickets
          </Link>
          .
        </p>
        <Panel className="flex flex-wrap items-center justify-between gap-4">
          <p className="flex items-center gap-3">
            <LifeBuoy size={20} className="shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
            ¿No puedes iniciar sesión?
          </p>
          <Link
            href="/forgot-password"
            className="rounded-full border px-5 py-2 font-terminal text-sm font-bold transition-colors hover:bg-[#9BE801]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ borderColor: FIGMA.accent, color: FIGMA.accent }}
          >
            Recuperar mi cuenta
          </Link>
        </Panel>
        <Panel className="flex flex-wrap items-center justify-between gap-4">
          <p className="flex items-center gap-3">
            <Mail size={20} className="shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
            ¿Tienes una consulta y no tienes sesión? Escríbenos.
          </p>
          <ContactUs className="rounded-full border px-5 py-2 font-terminal text-sm font-bold transition-colors hover:bg-[#9BE801]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]" />
        </Panel>
        <p className="flex items-center gap-2 text-sm">
          <ScrollText size={16} className="shrink-0" style={{ color: FIGMA.muted }} aria-hidden="true" />
          Estos textos describen el funcionamiento actual de la plataforma y pueden actualizarse.
        </p>
      </Section>
    </>
  );
}
