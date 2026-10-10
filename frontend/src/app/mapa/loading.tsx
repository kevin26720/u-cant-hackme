import { TerminalSplash } from '@/components/ui/terminal-splash';

/**
 * App Router loading UI for /mapa — shown automatically while the route
 * segment (and its JS chunk) is being prepared, instead of a blank dark
 * screen during that gap.
 */
export default function MapaLoading() {
  return <TerminalSplash />;
}
