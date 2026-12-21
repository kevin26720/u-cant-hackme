import { FIGMA } from '@/components/skill-tree/app-shell';

/**
 * Look shared by every card of /ajustes (settings-screen.tsx and security-section.tsx), so that the two files stay
 * in step: a two-column desktop grid, a type scale one notch above the first version (titles 40, text 30,
 * notes 26, fields and buttons 28) and titles in sentence case (never the `lowercase` class).
 */
/** Two columns with one gap for rows and columns. If the cards are an odd number, the last one takes the full row, so
 *  no half-empty row is ever left (`of-type`: the recovery-code modal is a sibling too and must not count). */
export const SETTINGS_GRID =
  'mt-8 grid w-full grid-cols-2 items-stretch gap-8 [&>section:last-of-type:nth-of-type(odd)]:col-span-2';
export const CARD = 'flex min-w-0 flex-col border-2 p-8 font-terminal';
export const CARD_STYLE = { background: FIGMA.panel, borderColor: FIGMA.edge } as const;
export const TITLE = 'text-[40px] font-bold leading-tight text-white';
export const BODY = 'text-[30px] leading-relaxed';
export const BODY_COLOR = '#C8CBD3';
export const NOTE = 'text-[26px]';
/** Inputs and buttons of the forms. */
export const FIELD =
  'h-[68px] w-full max-w-[640px] rounded-none border-2 border-transparent px-5 text-[28px] text-white outline-none placeholder:text-white/40 focus:border-[#9BE801]';
export const BTN = 'px-8 py-3 text-[28px] font-bold lowercase transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
