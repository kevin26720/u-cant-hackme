'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppHeader, AppSidebar, FIGMA, useShellUser, type NavKey } from '@/components/skill-tree/app-shell';
import { LootboxCard } from './lootbox-card';
import { InventorySection, InventorySlot } from './inventory-section';
import { BannerItem, ExtraChallengeItem, NicknameItem, RoundRewardItem } from './inventory-items';
import {
  AVATARS,
  BADGES,
  BANNERS,
  EXTRA_CHALLENGES,
  INITIAL_COMMON_BOXES,
  INITIAL_POINTS,
  INITIAL_SPECIAL_BOXES,
  LOOTBOXES,
  MONO_BOLD,
  NICKNAMES,
  SLOT_COUNTS,
  TEXT_24,
  TEXT_64,
  type LootboxKind,
} from './rewards-data';

const emptySlots = (total: number, filled: number) => Array.from({ length: Math.max(0, total - filled) }, (_, i) => i);

const PAGE_TITLE_STYLE = { ...MONO_BOLD, color: FIGMA.accent, textShadow: '0 4px 4px #0147AD' } as const;

/** /recompensas — "Recompensas" frame of PROTOTIPOS DE BAJA FIDELIDAD.
 *  Standalone like /mapa; runs on the mock data in rewards-data.ts. */
export function RewardsScreen() {
  const router = useRouter();
  const { isAdmin, userInitial } = useShellUser();

  const [points, setPoints] = useState(INITIAL_POINTS);
  const [accumulatedCommonBoxes, setAccumulatedCommonBoxes] = useState(INITIAL_COMMON_BOXES);
  const [accumulatedSpecialBoxes, setAccumulatedSpecialBoxes] = useState(INITIAL_SPECIAL_BOXES);

  // Currently equipped cosmetic of each kind.
  const [selectedBadgeId, setSelectedBadgeId] = useState<string | null>(BADGES[0]?.id ?? null);
  const [selectedAvatarId, setSelectedAvatarId] = useState<string | null>(AVATARS[0]?.id ?? null);
  const [selectedNicknameId, setSelectedNicknameId] = useState<string | null>(NICKNAMES[0]?.id ?? null);

  const counts: Record<LootboxKind, number> = { common: accumulatedCommonBoxes, special: accumulatedSpecialBoxes };
  const setCount = (kind: LootboxKind, fn: (n: number) => number) =>
    (kind === 'common' ? setAccumulatedCommonBoxes : setAccumulatedSpecialBoxes)(fn);

  // Mock economy: opening just consumes boxes (no loot table yet); redeeming
  // spends points for one more box.
  const open = (kind: LootboxKind) => setCount(kind, (n) => Math.max(0, n - 1));
  const openAll = (kind: LootboxKind) => setCount(kind, () => 0);
  const redeem = (kind: LootboxKind, cost: number) => {
    if (points < cost) return;
    setPoints((p) => p - cost);
    setCount(kind, (n) => n + 1);
  };

  // Ranking/admin are in-page views of /mapa, so everything that isn't this
  // module or the events screen goes back there.
  const navigate = (key: NavKey) => {
    if (key === 'eventos') router.push('/eventos');
    else if (key !== 'recompensas') router.push('/mapa');
  };

  return (
    <div className="relative flex h-screen flex-col overflow-hidden" style={{ background: FIGMA.base, color: '#fff' }}>
      <AppHeader userInitial={userInitial} />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar active="recompensas" isAdmin={isAdmin} onNavigate={navigate} />

        <main className="min-h-0 min-w-0 flex-1 overflow-y-auto px-[1.4vw] pb-8 pt-2">
          {/* ── Header: title left, points balance right ── */}
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
            <h1 className={TEXT_64} style={PAGE_TITLE_STYLE}>
              RECOMPENSAS
            </h1>
            <p
              role="status"
              aria-live="polite"
              className={`${TEXT_24} pb-1 text-white`}
              style={{ ...MONO_BOLD, textShadow: '0 2px 26px #00ABDD' }}
            >
              {points} pts disponibles
            </p>
          </div>

          {/* ── Lootboxes ── */}
          <div className="mt-[clamp(8px,1.5vw,28px)] flex flex-wrap justify-center gap-x-[clamp(16px,2.5vw,48px)] gap-y-8">
            {LOOTBOXES.map((box) => (
              <LootboxCard
                key={box.kind}
                box={box}
                count={counts[box.kind]}
                points={points}
                onOpen={() => open(box.kind)}
                onOpenAll={() => openAll(box.kind)}
                onRedeem={() => redeem(box.kind, box.redeemCost)}
              />
            ))}
          </div>

          {/* ── Inventory ── */}
          <h2 className={`${TEXT_64} mt-[clamp(16px,2.6vw,50px)]`} style={PAGE_TITLE_STYLE}>
            INVENTARIO
          </h2>

          <div className="mt-[clamp(8px,1vw,20px)] flex flex-col gap-[clamp(14px,2vw,38px)]">
            <InventorySection title="RETOS EXTRAS">
              <div className="grid grid-cols-5 gap-[clamp(8px,1.5vw,28px)]">
                {EXTRA_CHALLENGES.map((item) => (
                  <ExtraChallengeItem key={item.id} item={item} />
                ))}
                {emptySlots(SLOT_COUNTS.extraChallenges, EXTRA_CHALLENGES.length).map((i) => (
                  <InventorySlot key={i} label="Reto extra" className="aspect-[233/202]" />
                ))}
              </div>
            </InventorySection>

            <InventorySection title="ESTANDARTES">
              <div className="flex flex-col gap-[clamp(8px,1.4vw,26px)]">
                {BANNERS.map((item) => (
                  <BannerItem key={item.id} item={item} />
                ))}
                {emptySlots(SLOT_COUNTS.banners, BANNERS.length).map((i) => (
                  <InventorySlot key={i} label="Estandarte" className="aspect-[1562/251] rounded-[clamp(28px,4.7vw,90px)]" />
                ))}
              </div>
            </InventorySection>

            <InventorySection title="INSIGNIAS">
              <div className="grid grid-cols-5 gap-[clamp(8px,2vw,40px)] px-[clamp(8px,2vw,40px)]">
                {BADGES.map((item) => (
                  <RoundRewardItem
                    key={item.id}
                    item={item}
                    isSelected={item.id === selectedBadgeId}
                    onSelect={() => setSelectedBadgeId(item.id)}
                  />
                ))}
                {emptySlots(SLOT_COUNTS.badges, BADGES.length).map((i) => (
                  <InventorySlot key={i} label="Insignia" className="aspect-square rounded-full" />
                ))}
              </div>
            </InventorySection>

            <InventorySection title="AVATAR">
              <div className="grid grid-cols-5 gap-[clamp(8px,2vw,40px)] px-[clamp(8px,2vw,40px)]">
                {AVATARS.map((item) => (
                  <RoundRewardItem
                    key={item.id}
                    item={item}
                    framed
                    isSelected={item.id === selectedAvatarId}
                    onSelect={() => setSelectedAvatarId(item.id)}
                  />
                ))}
                {emptySlots(SLOT_COUNTS.avatars, AVATARS.length).map((i) => (
                  <InventorySlot key={i} label="Avatar" className="aspect-square rounded-full" />
                ))}
              </div>
            </InventorySection>

            <InventorySection title="APODOS">
              <div className="grid grid-cols-2 gap-x-[clamp(8px,2vw,40px)] gap-y-[clamp(6px,1vw,20px)] px-[clamp(8px,2vw,40px)] sm:grid-cols-4">
                {NICKNAMES.map((item) => (
                  <div key={item.id} className="h-[clamp(40px,4.4vw,84px)]">
                    <NicknameItem
                      item={item}
                      isSelected={item.id === selectedNicknameId}
                      onSelect={() => setSelectedNicknameId(item.id)}
                    />
                  </div>
                ))}
                {emptySlots(SLOT_COUNTS.nicknames, NICKNAMES.length).map((i) => (
                  <div key={i} className="h-[clamp(40px,4.4vw,84px)]">
                    <div
                      role="img"
                      aria-label="Apodo: espacio vacío"
                      className="h-full w-full border-b border-[#9BE801]/20 bg-white/[0.03]"
                    />
                  </div>
                ))}
              </div>
            </InventorySection>
          </div>
        </main>
      </div>
    </div>
  );
}
