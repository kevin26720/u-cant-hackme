import Link from 'next/link';
import PantherAnimation from '@/animations/PantherAnimation';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // Split taken from the Figma "LOGIN" frame (PROTOTIPOS DE BAJA FIDELIDAD): brand panel 857 px, form
    // module 1063 px, on a 1920 px artboard.
    <div className="ui-scale ui-scale-fixed min-h-screen font-terminal lg:grid lg:grid-cols-[857fr_1063fr]">
      {/* ── Brand panel (Left) ── */}
      {/* overflow-hidden: the panther is oversized and bleeds off the left/bottom/right edges of this panel. */}
      <aside className="relative hidden overflow-hidden bg-[#0C1222] lg:block">
        <h1
          className="relative z-10 px-12 pt-12 text-center font-bold leading-none text-[#9BE801]"
          style={{ fontSize: 'min(8vw, 170px)' }}
        >
          U CAN&apos;T HACK ME
        </h1>

        {/* Panther layer: sized from the panel width (aspect of the artwork, 4252×2318), mirrored so it faces
            right, with the head near the right edge and the paws cut by the bottom edge. The mirror is a CSS
            transform on the wrapper, so the image and the canvas flip together and the animation is untouched. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-[-100%] top-[10%] z-0 w-[230%]"
          style={{ aspectRatio: '4252 / 2318', transform: 'scaleX(-1)' }}
        >
          <PantherAnimation />
        </div>
      </aside>

      {/* ── Form panel (Right) ── */}
      <main className="flex min-h-screen items-center justify-center bg-white px-4 lg:px-6 py-12 text-black">
        {/* 758 px = the form module's width in Figma; a form marked `.auth-form-zoom` (login) gets it multiplied by
            the same factor the form is zoomed by, so it keeps 758 px in its own units. */}
        <div className="w-full max-w-[758px] has-[.auth-form-zoom]:max-w-[calc(758px*var(--auth-form-zoom))]">
          {children}
        </div>
      </main>
    </div>
  );
}
