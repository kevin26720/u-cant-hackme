import Link from 'next/link';
import PantherAnimation from '@/animations/PantherAnimation';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="ui-scale ui-scale-fixed min-h-screen font-terminal lg:grid lg:grid-cols-2">
      {/* ── Brand panel (Left) ── */}
      <aside className="relative hidden lg:flex flex-col items-center justify-center p-12 bg-[#0C1222]">
        <div className="w-full max-w-[887px] flex flex-col items-center relative">
          <h1 className="text-[#9BE801] font-bold text-center leading-none" style={{ fontSize: 'min(5vw, 80px)' }}>
            U CAN&apos;T HACK ME
          </h1>
          
          {/* Contenedor de Animación de Pantera */}
          <div 
            className="w-full aspect-video mt-10 relative overflow-hidden flex items-center justify-center"
            aria-label="Animación Lottie/Video de Pantera"
          >
            <PantherAnimation />
          </div>
        </div>
      </aside>

      {/* ── Form panel (Right) ── */}
      <main className="flex min-h-screen items-center justify-center bg-white px-4 lg:px-6 py-12 text-black">
        <div className="w-full max-w-[758px]">
          {children}
        </div>
      </main>
    </div>
  );
}
