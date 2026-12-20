/* eslint-disable @next/next/no-img-element */
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Download, FileText, Lightbulb, Megaphone, MessageSquare, ShieldCheck, TerminalSquare, Wifi } from 'lucide-react';
import { FIGMA } from '@/components/skill-tree/app-shell';
import { DOC_CATEGORIES } from './doc-data';
import { EventBannersPreview, MapPreview, RewardsPreview, VpnIndicatorsPreview } from './doc-previews';

const TEXT = '#C8CBD3';

/** One block of the page: anchor target, green-edged heading and the content. The heading is the section's name. */
function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 border-b py-10 first:pt-2 last:border-b-0" style={{ borderColor: FIGMA.edge }}>
      <h2 id={`${id}-title`} className="font-terminal text-2xl font-bold" style={{ color: FIGMA.accent }}>
        {title}
      </h2>
      <div className="mt-4 space-y-4 text-base leading-relaxed" style={{ color: TEXT }}>
        {children}
      </div>
    </section>
  );
}

function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border p-5 ${className}`} style={{ background: FIGMA.panel, borderColor: FIGMA.edge }}>
      {children}
    </div>
  );
}

function SubTitle({ children }: { children: ReactNode }) {
  return <h3 className="pt-2 font-terminal text-lg font-bold text-white">{children}</h3>;
}

function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 marker:text-[#9BE801]">
      {items.map((it, i) => (
        <li key={i}>{it}</li>
      ))}
    </ul>
  );
}

/** Inline emphasis: white and bold against the grey body text. */
function Strong({ children }: { children: ReactNode }) {
  return <strong className="text-white">{children}</strong>;
}

export function DocSections() {
  return (
    <>
      <Section id="ciberseguridad" title="Ciberseguridad educativa y hacking ético">
        <p>
          <Strong>U can&apos;t hackme</Strong> es una plataforma para aprender ciberseguridad practicando. Aquí atacas sistemas vulnerables
          que fueron construidos a propósito para eso, de modo que puedes equivocarte, probar y repetir sin afectar a nadie.
        </p>
        <p>
          El <Strong>hacking ético</Strong> consiste en usar las mismas técnicas que un atacante, pero con autorización y con el objetivo de
          encontrar y corregir fallas. Lo que practiques en la plataforma solo es válido dentro de ella: nunca lo apliques contra sistemas
          ajenos sin permiso expreso.
        </p>
        <Panel className="flex items-start gap-3">
          <ShieldCheck size={22} className="mt-0.5 shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
          <p>
            Cada reto enseña una técnica y también cómo se corrige. Por eso, al resolverlo, puedes consultar su solución y entender la falla
            desde el lado de la defensa.
          </p>
        </Panel>
      </Section>

      <Section id="laboratorios" title="Laboratorios virtuales y Capture the Flag">
        <p>
          Un <Strong>laboratorio</Strong> es un entorno virtual aislado que se despliega solo para ti cuando inicias un reto y se apaga cuando lo
          detienes. Al estar aislado, nada de lo que hagas allí afecta a otros jugadores ni a la plataforma.
        </p>
        <p>
          La dinámica es <Strong>Capture the Flag (CTF)</Strong>: dentro del laboratorio hay una <Strong>flag</Strong>, una cadena de texto
          secreta que solo obtienes si logras explotar la vulnerabilidad. Cuando la encuentras, la escribes en el reto y, si es correcta, se
          marca como resuelto y ganas sus puntos.
        </p>
        <Panel>
          <SubTitle>El flujo de un reto en cuatro pasos</SubTitle>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 marker:font-bold marker:text-[#9BE801]">
            <li>Elige un reto en el mapa y lee su descripción.</li>
            <li>Pulsa «iniciar reto» para desplegar tu laboratorio y conéctate por VPN.</li>
            <li>Encuentra la flag y envíala en el campo del reto.</li>
            <li>Detén el laboratorio cuando termines.</li>
          </ol>
        </Panel>
        <Panel className="flex items-start gap-3">
          <Lightbulb size={22} className="mt-0.5 shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
          <p>
            Si te atascas, cada reto tiene <Strong>pistas</Strong> y una <Strong>solución</Strong>. Las pistas cuestan puntos y te pedimos confirmar
            antes de usarlas; una vez resuelto el reto, son gratis.
          </p>
        </Panel>
      </Section>

      <Section id="categorias" title="Tipos de reto: forense, cripto y web">
        <p>Los retos se agrupan en tres categorías. Cada una tiene su propio color en el mapa y entrena habilidades distintas.</p>
        <div className="grid gap-4 lg:grid-cols-3">
          {DOC_CATEGORIES.map((c) => (
            <article
              key={c.branch}
              data-testid={`doc-category-${c.branch}`}
              className="flex flex-col rounded-lg border p-5"
              style={{ background: FIGMA.panel, borderColor: c.color, boxShadow: `0 0 18px ${c.color}22` }}
            >
              <div className="flex items-center gap-3">
                <img src={c.image} alt="" aria-hidden="true" className="h-14 w-14 object-contain" />
                <h3 className="font-terminal text-xl font-bold" style={{ color: c.color }}>
                  {c.title}
                </h3>
              </div>
              <p className="mt-3 text-sm leading-relaxed">{c.summary}</p>
              <p className="mt-4 font-terminal text-xs font-bold uppercase tracking-wide text-white">Habilidades que obtienes</p>
              <ul className="mt-2 flex flex-wrap gap-2 p-0">
                {c.skills.map((s) => (
                  <li
                    key={s}
                    className="list-none rounded-full border px-3 py-1 text-xs"
                    style={{ borderColor: `${c.color}88`, color: c.color, background: `${c.color}14` }}
                  >
                    {s}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
        <p>
          En los retos <Strong>web</Strong> la flag cambia en cada laboratorio, así que debes explotar la falla de verdad. En los de{' '}
          <Strong>forense</Strong> y <Strong>cripto</Strong> el archivo o el mensaje es el mismo para todos, por lo que puedes volver a enviar la
          flag para mejorar tu puntaje (por ejemplo, tras haber usado pistas) sin que te la rechacen por repetida.
        </p>
      </Section>

      <Section id="mapa" title="El mapa de retos">
        <p>
          El mapa es un árbol de habilidades: cada nodo es un reto y las ramas indican qué debes resolver antes. Al tocar un nodo ves su detalle,
          su dificultad y sus puntos. También puedes alternar entre los retos oficiales y los que sube la comunidad.
        </p>
        <MapPreview />
        <Bullets
          items={[
            <>
              Las ramas <Strong>forense</Strong>, <Strong>web</Strong> y <Strong>cripto</Strong> comparten un tronco común.
            </>,
            <>Un nodo bloqueado se desbloquea al resolver los retos de los que depende.</>,
            <>Hay retos extra secretos que solo aparecen en tu mapa si un cofre te los entrega.</>,
          ]}
        />
      </Section>

      <Section id="gamificacion" title="Gamificación: puntos, ranking, cofres y más">
        <p>
          Aprender también tiene que motivar. La plataforma suma varias mecánicas que premian tu avance sin cambiar lo que importa: entender cada
          técnica.
        </p>
        <RewardsPreview />
        <div className="grid gap-4 md:grid-cols-2">
          <Panel>
            <SubTitle>Puntos</SubTitle>
            <p className="mt-2 text-sm">
              Los ganas al resolver un reto con la flag correcta. Son la moneda de la plataforma: miden tu progreso, definen tu lugar en el ranking y
              sirven para canjear cofres o pedir pistas. Tu saldo se ve en Recompensas.
            </p>
          </Panel>
          <Panel>
            <SubTitle>Ranking</SubTitle>
            <p className="mt-2 text-sm">
              Ordena a los jugadores por los puntos ganados durante el mes. Los tres primeros ocupan el podio y lo que tengas equipado se muestra
              junto a tu nombre.
            </p>
          </Panel>
          <Panel>
            <SubTitle>Cofres y recompensas</SubTitle>
            <p className="mt-2 text-sm">
              Cada cofre tiene su precio en puntos: lo canjeas y lo abres para descubrir su contenido. Los premios llegan al inventario: retos extra,
              estandartes, insignias, avatares y apodos que puedes equipar.
            </p>
          </Panel>
          <Panel>
            <SubTitle>Encuestas posteriores al reto</SubTitle>
            <p className="mt-2 text-sm">
              Al resolver un reto oficial te preguntamos qué tal estuvo. Toma un minuto, puedes omitirla y sirve para mejorar la calidad de los
              retos.
            </p>
          </Panel>
        </div>
        <Panel className="flex items-start gap-3">
          <MessageSquare size={22} className="mt-0.5 shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
          <p>
            <Strong>Tutoriales con ventanas.</Strong> La primera vez que entras a retos, eventos, ranking, puntos o foro aparece una guía corta y
            consecutiva. Puedes pulsar «Saltar» para verla otra vez después o «No mostrar de nuevo». El botón «?» junto al título de cada módulo la
            abre cuando quieras.
          </p>
        </Panel>
      </Section>

      <Section id="eventos" title="Eventos">
        <p>
          Los eventos son competencias con fechas de inicio y fin. El calendario muestra la semana de lunes a domingo, con el día de hoy
          resaltado, y a la izquierda tienes la lista de eventos. Cada evento tiene tareas que debes resolver y tu avance se guarda en tu cuenta.
        </p>
        <EventBannersPreview />
      </Section>

      <Section id="vpn" title="Conexión OpenVPN (TCP)">
        <p>
          Los laboratorios no se exponen a internet: se accede a ellos por un túnel <Strong>OpenVPN sobre TCP</Strong>. Con la VPN conectada, el
          laboratorio de tu reto queda accesible desde tu propia máquina y puedes usar tus herramientas habituales.
        </p>
        <Panel>
          <SubTitle>Cómo conectarte</SubTitle>
          <ol className="mt-3 space-y-3">
            <li className="flex items-start gap-3">
              <Download size={20} className="mt-0.5 shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
              <span>
                Abre un reto y pulsa el botón de VPN. Luego usa <Strong>Descargar certificado</Strong> para obtener tu perfil personal (archivo{' '}
                <code className="text-white">.ovpn</code>). Es solo tuyo: no lo compartas.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <TerminalSquare size={20} className="mt-0.5 shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
              <span>
                En Linux o macOS ejecuta <code className="text-white">sudo openvpn --config uchm.ovpn</code>. En Windows importa el archivo en
                OpenVPN Connect o en OpenVPN GUI y conéctate.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <Wifi size={20} className="mt-0.5 shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
              <span>Con el túnel activo, inicia el reto y ataca su laboratorio por la dirección que te muestra la plataforma.</span>
            </li>
          </ol>
        </Panel>
        <SubTitle>Indicador de estado</SubTitle>
        <p>Junto al laboratorio verás si tu conexión está activa. Cuando lo está, también aparece la IP que te asignó el túnel.</p>
        <VpnIndicatorsPreview />
      </Section>

      <Section id="foro" title="Foro">
        <p>
          El foro es el canal de la plataforma para <Strong>anuncios oficiales</Strong>: avisos, novedades y comunicados del equipo. También
          anuncia automáticamente los <Strong>retos de la comunidad</Strong> que suben otros usuarios, con el nombre de su creador.
        </p>
        <Panel className="flex items-start gap-3">
          <Megaphone size={22} className="mt-0.5 shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
          <p>
            Si hay publicaciones nuevas, verás un signo de admiración rojo sobre el ícono del foro en la barra lateral. Desaparece cuando las
            lees.
          </p>
        </Panel>
      </Section>

      <Section id="soporte" title="Soporte y tickets">
        <p>
          Si algo no funciona, puedes avisarle al equipo desde la propia plataforma. Cada pantalla tiene un enlace <Strong>«reportar»</Strong> que
          envía el problema junto con su contexto (el módulo y el reto, evento o recompensa en el que estabas), así que no necesitas explicar
          dónde ocurrió.
        </p>
        <Bullets
          items={[
            <>Para problemas de tu cuenta o de un ajuste, usa «reportar un problema» en Ajustes.</>,
            <>
              Cada reporte crea un <Strong>ticket</Strong> y el equipo lo revisa.
            </>,
            <>
              Tus tickets y las respuestas del equipo se consultan en el <Strong>historial</Strong>, también en Ajustes.
            </>,
          ]}
        />
        <Panel className="flex flex-wrap items-center justify-between gap-4">
          <p className="flex items-center gap-3">
            <FileText size={20} className="shrink-0" style={{ color: FIGMA.accent }} aria-hidden="true" />
            ¿Necesitas reportar algo ahora?
          </p>
          <Link
            href="/ajustes"
            className="rounded-full border px-5 py-2 font-terminal text-sm font-bold transition-colors hover:bg-[#9BE801]/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9BE801]"
            style={{ borderColor: FIGMA.accent, color: FIGMA.accent }}
          >
            Ir a Ajustes
          </Link>
        </Panel>
      </Section>
    </>
  );
}
