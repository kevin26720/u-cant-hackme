import type { ElementType, ReactNode } from 'react';

/**
 * The main title of a module ("RETOS DISPONIBLES", "CALENDARIO DE EVENTOS", "TOP GLOBALES", "FORO", "RECOMPENSAS",
 * "AJUSTES"…): the one of /mapa — 30 px bold, uppercase, 0.04em tracking, neon green with its soft glow. The look
 * lives in `.module-title` (globals.css, "MODULE TITLE"), which also cancels the Phase 9C `zoom` of the screens that
 * run under `ui-scale`, so the title measures the same on screen in every module. Use it for every module heading
 * instead of repeating sizes and colours.
 */
export function ModuleTitle({
  as: Tag = 'h1',
  className = '',
  children,
}: {
  as?: ElementType;
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={`module-title font-terminal font-bold uppercase leading-none tracking-[0.04em] ${className}`.trim()}>{children}</Tag>;
}
