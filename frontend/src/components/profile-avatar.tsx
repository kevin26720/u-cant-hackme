/* eslint-disable @next/next/no-img-element */
import type { CSSProperties } from 'react';
import { nicknameInitial } from '@/lib/nickname';

const GREEN = '#9BE801';
const DARK = '#0C1222';

/**
 * The picture of a player in Comunidad and Ranking. With an equipped avatar (`src`) it is that artwork;
 * without one it is the default: a neon-green circle with the first letter of the player's name, the same
 * look as the header's avatar button. The caller gives the size and the ring (border) through `className` /
 * `style`, exactly as it did for the old <img>, so the layouts do not change. The letter is sized from the
 * circle itself (container query units), so it fits a 28 px comment avatar and a podium one alike.
 */
export function ProfileAvatar({
  name,
  src,
  className = '',
  style,
}: {
  name: string;
  /** Equipped avatar artwork, when the player has one. */
  src?: string | null;
  className?: string;
  style?: CSSProperties;
}) {
  if (src) {
    return <img src={src} alt={`Avatar de ${name}`} className={`rounded-full object-cover ${className}`} style={style} />;
  }
  return (
    <span
      role="img"
      aria-label={`Avatar de ${name}`}
      className={`flex items-center justify-center rounded-full font-bold leading-none ${className}`}
      style={{ background: GREEN, color: DARK, containerType: 'size', fontFamily: 'var(--font-jetbrains-mono), ui-monospace, monospace', ...style }}
    >
      <span aria-hidden="true" style={{ fontSize: 'min(58cqw, 58cqh)' }}>
        {nicknameInitial(name)}
      </span>
    </span>
  );
}
