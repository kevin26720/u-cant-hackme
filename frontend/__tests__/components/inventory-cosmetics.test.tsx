import { fireEvent, render, screen } from '@testing-library/react';
import { COSMETIC_POOL, CREATOR_BADGE, DEFAULT_NICKNAMES } from '@/components/rewards/cosmetics-catalog';
import { buildInventory, toggleEquipped } from '@/components/rewards/inventory';
import { BannerItem, NicknameItem, RoundRewardItem } from '@/components/rewards/inventory-items';
import { ProfileAvatar } from '@/components/profile-avatar';
import { useState } from 'react';

describe('inventory of a player (buildInventory)', () => {
  it('a brand-new player owns only the "Pantera" apodo: no burned-in cosmetics', () => {
    const inv = buildInventory({ isCreator: false });
    expect(inv.banners).toEqual([]);
    expect(inv.badges).toEqual([]);
    expect(inv.avatars).toEqual([]);
    expect(inv.nicknames.map((n) => n.label)).toEqual(['PANTERA']);
  });

  it('everyone keeps Pantera, also with cosmetics from chests', () => {
    const inv = buildInventory({ isCreator: false, ownedIds: ['bn-1', 'av-1', 'bd-1'] });
    expect(inv.nicknames).toEqual(DEFAULT_NICKNAMES);
    expect(inv.banners.map((b) => b.id)).toEqual(['bn-1']);
    expect(inv.avatars.map((a) => a.id)).toEqual(['av-1']);
    expect(inv.badges.map((b) => b.id)).toEqual(['bd-1']);
  });

  it('the Creador badge is there only with the Creador status and is not a chest reward', () => {
    expect(buildInventory({ isCreator: true }).badges).toEqual([CREATOR_BADGE]);
    expect(buildInventory({ isCreator: false }).badges).toEqual([]);
    const pool = [...COSMETIC_POOL.badges, ...COSMETIC_POOL.banners, ...COSMETIC_POOL.avatars, ...COSMETIC_POOL.nicknames];
    expect(pool.map((c) => c.id)).not.toContain(CREATOR_BADGE.id);
    // Pantera is not a chest reward either.
    expect(pool.map((c) => c.id)).not.toContain(DEFAULT_NICKNAMES[0].id);
  });

  it('the old burned-in cosmetics are now the pool of possible rewards', () => {
    expect(COSMETIC_POOL.banners).toHaveLength(11);
    expect(COSMETIC_POOL.badges).toHaveLength(11);
    expect(COSMETIC_POOL.avatars).toHaveLength(11);
  });

  it('ignores ids that are not in the catalog', () => {
    expect(buildInventory({ isCreator: false, ownedIds: ['nope'] }).banners).toEqual([]);
  });

  it('toggleEquipped equips, switches and unequips', () => {
    expect(toggleEquipped(null, 'a')).toBe('a');
    expect(toggleEquipped('a', 'b')).toBe('b');
    expect(toggleEquipped('a', 'a')).toBeNull();
  });
});

describe('equipped indicator and unequipping', () => {
  function Harness() {
    const [eq, setEq] = useState<string | null>(null);
    const item = { id: 'x', imageUrl: '/a.png', label: 'Hacker' };
    return (
      <>
        <RoundRewardItem item={item} isSelected={eq === 'x'} onSelect={() => setEq(toggleEquipped(eq, 'x'))} />
        <NicknameItem item={{ id: 'n', label: 'PANTERA' }} isSelected={eq === 'n'} onSelect={() => setEq(toggleEquipped(eq, 'n'))} />
        <BannerItem item={{ id: 'b', imageUrl: '/b.png' }} isSelected={eq === 'b'} onSelect={() => setEq(toggleEquipped(eq, 'b'))} />
      </>
    );
  }

  it('clicking an equipped cosmetic unequips it; the outline (not a check) marks the equipped one', () => {
    const { container } = render(<Harness />);
    const nick = screen.getByRole('button', { name: 'PANTERA' });
    expect(nick).toHaveAttribute('aria-pressed', 'false');
    expect(container.querySelector('.inv-equipped')).toBeNull();
    fireEvent.click(nick);
    expect(nick).toHaveAttribute('aria-pressed', 'true');
    expect(nick).toHaveClass('inv-equipped');
    expect(screen.queryByAltText('Seleccionado')).not.toBeInTheDocument();
    fireEvent.click(nick);
    expect(nick).toHaveAttribute('aria-pressed', 'false');
    expect(container.querySelector('.inv-equipped')).toBeNull();
  });

  it('banners can be equipped and unequipped too, with the outline', () => {
    render(<Harness />);
    const banner = screen.getByRole('button', { name: /Estandarte/ });
    fireEvent.click(banner);
    expect(banner).toHaveClass('inv-equipped');
    expect(banner).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(banner);
    expect(banner).not.toHaveClass('inv-equipped');
  });

  it('round items (avatars / badges): the artwork gets the outline and only one item per category is equipped', () => {
    render(<Harness />);
    const round = screen.getByRole('button', { name: /Hacker/ });
    fireEvent.click(round);
    expect(round.querySelector('.inv-equipped')).not.toBeNull();
    fireEvent.click(round);
    expect(round.querySelector('.inv-equipped')).toBeNull();
  });
});

describe('ProfileAvatar (default avatar with the initial)', () => {
  it('without an equipped avatar it is a green circle with the first letter, uppercased', () => {
    render(<ProfileAvatar name="Kreighner" />);
    const av = screen.getByRole('img', { name: 'Avatar de Kreighner' });
    expect(av).toHaveTextContent('K');
    expect(av).toHaveStyle({ background: '#9BE801' });
  });

  it('takes the letter of a lowercase name and has a fallback for an empty one', () => {
    const { rerender } = render(<ProfileAvatar name="pantera" />);
    expect(screen.getByRole('img')).toHaveTextContent('P');
    rerender(<ProfileAvatar name="" />);
    expect(screen.getByRole('img')).toHaveTextContent('U');
  });

  it('with an equipped avatar it shows its artwork instead', () => {
    render(<ProfileAvatar name="Kreighner" src="/recompensas/avatar-1.png" />);
    expect(screen.getByRole('img', { name: 'Avatar de Kreighner' })).toHaveAttribute('src', '/recompensas/avatar-1.png');
  });

  it('keeps the ring and size the caller gives', () => {
    render(<ProfileAvatar name="Ana" className="border-[4px]" style={{ width: 40, height: 40, borderColor: '#FDB813' }} />);
    expect(screen.getByRole('img')).toHaveStyle({ width: '40px', borderColor: '#FDB813' });
  });
});
