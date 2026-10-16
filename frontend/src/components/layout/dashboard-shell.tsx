'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Shield, LogOut,
  LayoutDashboard, Boxes, Users, FileText,
  PanelLeftClose, PanelLeftOpen
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth';
import { LabsLoadingOverlay } from '@/components/layout/labs-loading-overlay';
import { LabsTopProgress } from '@/components/layout/labs-top-progress';
import { useWheelUi } from '@/lib/wheel-ui.store';
import { motion, AnimatePresence } from 'framer-motion';

// The user-facing dashboard (labs, ranking, community, news, profile) was
// removed — /mapa is the app's front end for regular users now. This shell
// only serves the admin panel, so it carries admin links only.
const adminLinks = [
  { href: '/templates', label: 'Templates', icon: LayoutDashboard },
  { href: '/instances', label: 'Instances', icon: Boxes },
  { href: '/users', label: 'Users', icon: Users },
  { href: '/audit', label: 'Audit Log', icon: FileText },
];

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { user, isLoading, loadUser, clearAuth } = useAuth();
  const pathname = usePathname();
  const isAdmin = user?.role === 'admin';
  const [time, setTime] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const isWheelOpen = useWheelUi((s) => s.isWheelOpen);

  useEffect(() => {
    loadUser();
    const interval = setInterval(() => {
      setTime(new Date().toISOString().split('T')[1].slice(0, 8) + ' UTC');
    }, 1000);
    return () => clearInterval(interval);
  }, [loadUser]);

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <motion.div
          className="text-center space-y-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
        >
          <Shield className="h-8 w-8 text-primary mx-auto" />
          <p className="text-sm text-muted-foreground">Cargando sesión…</p>
        </motion.div>
      </div>
    );
  }

  const operatorName = user?.email?.split('@')[0] || 'Usuario';
  const initials = operatorName.slice(0, 2).toUpperCase();

  return (
    <div
      className="flex h-screen w-full overflow-hidden bg-background font-sans text-foreground"
      /* Expose sidebar width as CSS variable so terminal-console.tsx can read it */
      style={{ '--sidebar-w': sidebarOpen ? '256px' : '56px' } as React.CSSProperties}
    >
      <LabsTopProgress />

      {/* LEFT SIDEBAR — dims and stops accepting input while the category wheel is open */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarOpen ? 256 : 56, opacity: isWheelOpen ? 0.35 : 1 }}
        transition={{ width: { type: 'spring', stiffness: 260, damping: 28 }, opacity: { duration: 0.2 } }}
        style={{ pointerEvents: isWheelOpen ? 'none' : 'auto' }}
        className="hidden lg:flex flex-col border-r border-border bg-card relative z-20 shrink-0 overflow-hidden"
      >
        {/* Logo / Brand */}
        <div className="h-16 flex items-center border-b border-border shrink-0">
          <Link href="/mapa" className={cn("flex items-center gap-3 min-w-0", sidebarOpen ? "px-5" : "px-4 justify-center")}>
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-primary-foreground shrink-0">
              <Shield className="h-4.5 w-4.5" strokeWidth={2} />
            </div>
            <AnimatePresence>
              {sidebarOpen && (
                <motion.span
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  className="text-sm font-semibold text-foreground whitespace-nowrap"
                >
                  CiberSistema
                </motion.span>
              )}
            </AnimatePresence>
          </Link>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-4 space-y-0.5 scrollbar-none px-2">
          {isAdmin && (
            <div>
              {sidebarOpen && (
                <div className="mb-2 px-2 text-xs font-medium text-muted-foreground">Admin</div>
              )}
              {adminLinks.map((link) => {
                const isActive = pathname === link.href;
                return (
                  <Link key={link.href} href={link.href} className="block mb-0.5">
                    <div
                      title={!sidebarOpen ? link.label : undefined}
                      style={{
                        backgroundColor: isActive ? 'rgba(245,158,11,0.12)' : undefined,
                        borderLeft: `3px solid ${isActive ? '#F59E0B' : 'transparent'}`,
                      }}
                      className={cn(
                        'flex items-center gap-3 rounded-lg pl-2.5 pr-3 py-2 transition-colors',
                        sidebarOpen ? '' : 'justify-center',
                        isActive ? 'text-amber-400' : 'text-[#8A8A8A] hover:text-amber-400 hover:bg-secondary'
                      )}
                    >
                      <link.icon className="h-5 w-5 shrink-0" strokeWidth={1.5} />
                      {sidebarOpen && <span className="text-[13px] font-medium whitespace-nowrap">{link.label}</span>}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </nav>

        {/* User info + collapse toggle */}
        <div className={cn("border-t border-border shrink-0", sidebarOpen ? "p-4" : "p-2")}>
          {sidebarOpen ? (
            <div className="flex items-center gap-3 mb-3">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold text-foreground"
                title={operatorName}
              >
                {initials}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-white truncate">
                  {operatorName}{isAdmin ? ' · Admin' : ''}
                </p>
                <p className="text-[11px] text-muted-foreground">Activo</p>
              </div>
            </div>
          ) : (
            <div className="mb-2 flex justify-center">
              <div
                className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-foreground"
                title={operatorName}
              >
                {initials}
              </div>
            </div>
          )}
          <button
            onClick={() => { clearAuth(); window.location.href = '/api/auth/sign-out'; }}
            title="Cerrar sesión"
            className={cn(
              "flex items-center gap-2 py-2 text-sm text-[#F85149] hover:opacity-80 transition-opacity",
              sidebarOpen ? "w-full" : "w-full justify-center"
            )}
          >
            <LogOut className="w-4.5 h-4.5 shrink-0" />
            {sidebarOpen && "Cerrar sesión"}
          </button>
          {/* Collapse toggle */}
          <button
            onClick={() => setSidebarOpen(o => !o)}
            className="mt-1 w-full flex items-center justify-center gap-2 rounded-lg py-1.5 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
            title={sidebarOpen ? "Contraer panel" : "Expandir panel"}
          >
            {sidebarOpen ? <PanelLeftClose className="w-4.5 h-4.5" /> : <PanelLeftOpen className="w-4.5 h-4.5" />}
            {sidebarOpen && <span>Contraer</span>}
          </button>
        </div>
      </motion.aside>

      {/* MAIN CONTENT AREA */}
      <div className="flex-1 flex flex-col relative z-10 overflow-hidden">

        {/* TOP BAR */}
        <header className="h-14 shrink-0 border-b border-border bg-card flex items-center justify-between px-6">
          {/* Mobile brand */}
          <div className="lg:hidden flex items-center gap-2">
            <Shield className="h-5 w-5 text-primary" />
            <span className="text-sm font-semibold">CiberSistema</span>
          </div>

          <div className="hidden lg:block" />

          <div className="flex items-center gap-4">
            <div className="font-hud hidden sm:block text-sm font-bold text-muted-foreground">
              {time}
            </div>
            <button onClick={() => { clearAuth(); window.location.href = '/api/auth/sign-out'; }} className="lg:hidden p-2 text-muted-foreground hover:text-foreground">
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* MOBILE NAV */}
        <nav className="flex lg:hidden items-center gap-2 px-4 py-2 border-b border-border bg-background overflow-x-auto scrollbar-none shrink-0">
          {(isAdmin ? adminLinks : []).map((link) => {
            const isActive = pathname === link.href || pathname.startsWith(link.href + '/');
            return (
              <Link key={link.href} href={link.href}
                className={cn(
                  'shrink-0 rounded-full px-3 py-1.5 text-sm transition-colors',
                  isActive ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'
                )}>
                {link.label}
              </Link>
            );
          })}
        </nav>

        {/* PAGE CONTENT */}
        <main className="flex-1 overflow-y-auto relative">
          <div className="mx-auto max-w-7xl p-4 md:p-6 lg:p-8">
            {children}
          </div>
        </main>
      </div>

      <LabsLoadingOverlay />
    </div>
  );
}
