/** The classic macOS three-dot window control cluster, used purely as a
 *  decorative "terminal window" accent next to the logo/chrome. */
export function WindowChromeDots({ className = '' }: { className?: string }) {
  return (
    <div className={`flex items-center gap-1.5 ${className}`} aria-hidden="true">
      <span className="h-2 w-2 rounded-full bg-[#FF5F56]" />
      <span className="h-2 w-2 rounded-full bg-[#FFBD2E]" />
      <span className="h-2 w-2 rounded-full bg-[#27C93F]" />
    </div>
  );
}
