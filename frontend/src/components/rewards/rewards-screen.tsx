'use client';

import { ModuleTitle } from '@/components/ui/module-title';
import { TutorialHelp } from '@/components/tutorial/tutorial-help';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useCosmetics } from '@/lib/cosmetics-store';
import { useExtraChallenges } from '@/components/skill-tree/use-extra-challenges';
import { CREATOR_BADGE } from './cosmetics-catalog';
import { CreatorBadgeArt } from '@/components/creator-unlock/creator-badge';
import { useCreatorStatus } from '@/components/creator-unlock/use-creator-status';
import { ICON_IMAGES } from '@/components/skill-tree/skill-node';
import type { CrateOpenResult, CrateStatus } from '@/lib/types';
import { AppHeader, AppSidebar, FIGMA, useShellNavigate, useShellUser } from '@/components/skill-tree/app-shell';
import { useNotices } from '@/lib/notices.store';
import { LootboxCard } from './lootbox-card';
import { CrateOpeningOverlay } from './opening/crate-opening-overlay';
import { loadExtraNodeLookup, rewardFromOpenResult } from './opening/opening-rewards';
import type { OpeningReward } from './opening/opening-types';
import { InventorySection, InventorySlot } from './inventory-section';
import { BannerItem, ExtraChallengeItem, NicknameItem, RoundRewardItem } from './inventory-items';
import { buildInventory, CATEGORY_OF, equippedFromServer, toggleEquipped, type Equipped } from './inventory';
import { ReportButton } from '@/components/support/report-button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  LOOTBOXES,
  MONO_BOLD,
  SLOT_COUNTS,
  TEXT_POINTS,
  type ExtraChallengeReward,
  type LootboxKind,
} from './rewards-data';

const emptySlots = (total: number, filled: number) => Array.from({ length: Math.max(0, total - filled) }, (_, i) => i);


/** /recompensas — "Recompensas" frame of PROTOTIPOS DE BAJA FIDELIDAD.
 *  Standalone like /mapa. Chests and points are real (labs.crateStatus / redeemCrate / openCrate). The
 *  inventory shows what the player owns (inventory.ts): extra challenges from the unlock list, the Creador
 *  badge while they have that status, the default "Pantera" apodo and the cosmetics their chests gave. */
export function RewardsScreen() {
  const { isAdmin, userInitial } = useShellUser();

  // Chests and points come from the backend: chests are earned by solving challenges with their full
  // points, or redeemed here with points (the only thing points can be spent on).
  const user = useAuth((st) => st.user);
  const [status, setStatus] = useState<CrateStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [statusFailed, setStatusFailed] = useState(false);
  // The chest whose redeem is waiting for the player's confirmation: points are the only currency and the spend has no undo.
  const [confirmRedeem, setConfirmRedeem] = useState<LootboxKind | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  // The chests being opened right now, for the opening animation (null when none is playing).
  const [opening, setOpening] = useState<{ kind: LootboxKind; rewards: OpeningReward[] } | null>(null);
  // RETOS EXTRAS: the secret challenges a chest unlocked for this player (the same unlock list the
  // /mapa tree reads, so a challenge shows up here and on the map together).
  const extras = useExtraChallenges(!!user);
  const extraChallenges: ExtraChallengeReward[] = extras.items.map((n) => ({
    id: n.id,
    title: n.title,
    category: n.branch,
    image: n.image ?? ICON_IMAGES[n.icon] ?? '/nodo.png',
    color: n.color,
  }));
  // INSIGNIAS: the Creador badge shows once the player has the status (300 points or 3 solved challenges).
  const isCreator = useCreatorStatus(!!user);
  const refresh = useCallback(() => {
    api.labs
      .crateStatus()
      .then((s) => {
        setStatus(s);
        setStatusFailed(false);
      })
      .catch(() => setStatusFailed(true));
  }, []);
  useEffect(() => {
    if (user) refresh();
  }, [user, refresh]);

  // What the player owns and wears comes from the shared cosmetics store (GET /cosmetics/me), the same
  // copy /ranking draws from. Clicking the equipped cosmetic again unequips it; the store shows the
  // change at once, saves it with PUT /cosmetics/me/equipped and goes back if the server refuses.
  const cosmetics = useCosmetics((st) => st.state);
  const equipped = equippedFromServer(cosmetics);
  useEffect(() => {
    if (user) useCosmetics.getState().load(user.id).catch(() => {});
  }, [user]);
  const inventory = buildInventory({ isCreator, ownedIds: cosmetics?.owned });
  const toggle = (kind: keyof Equipped, id: string) => {
    useCosmetics.getState().equip(CATEGORY_OF[kind], toggleEquipped(equipped[kind], id)).catch(fail);
  };

  // The sidebar's red "!" counts only chests still to open: tell it the moment the status changes (load, redeem, open).
  useEffect(() => {
    if (status) useNotices.getState().setChests(status.common + status.special);
  }, [status]);

  const points = status?.points ?? 0;
  const counts: Record<LootboxKind, number> = { common: status?.common ?? 0, special: status?.special ?? 0 };

  const fail = (err: unknown) =>
    setNotice({ ok: false, text: err instanceof ApiError ? err.message : 'No se pudo completar la acción.' });

  // The server draws what a chest gives: a cosmetic or an extra challenge. "Abrir todos" opens every chest of that kind.
  const open = async (kind: LootboxKind, times = 1) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const names: string[] = [];
      const results: CrateOpenResult[] = [];
      let message: string | null = null;
      for (let i = 0; i < times; i++) {
        const res = await api.labs.openCrate(kind);
        setStatus(res.status);
        const given = res.reward?.name ?? res.unlocked?.name;
        if (given) {
          names.push(given);
          results.push(res);
        } else {
          message = res.message;
          break;
        }
      }
      // What the chests gave plays as the opening animation; the server's message still shows when a chest was empty.
      if (results.length > 0) {
        const lookup = results.some((r) => r.unlocked) ? await loadExtraNodeLookup() : undefined;
        const rewards = results.map((r) => rewardFromOpenResult(r, lookup)).filter((r): r is OpeningReward => r !== null);
        setOpening({ kind, rewards });
      }
      if (message) setNotice({ ok: true, text: message });
      else setNotice({ ok: true, text: `Obtuviste: ${names.join(', ')}.` });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      // Whatever the chests gave now belongs in the inventory below: extra challenges and cosmetics.
      extras.reload();
      if (user) useCosmetics.getState().load(user.id).catch(() => {});
    }
  };
  const redeem = async (kind: LootboxKind) => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      setStatus(await api.labs.redeemCrate(kind));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const navigate = useShellNavigate('recompensas');
  const redeemBox = LOOTBOXES.find((b) => b.kind === confirmRedeem);
  const redeemCost = redeemBox ? (status?.costs?.[redeemBox.kind] ?? redeemBox.redeemCost) : 0;

  return (
    <div className="relative flex h-screen flex-col overflow-hidden" style={{ background: FIGMA.base, color: '#fff' }}>
      <AppHeader userInitial={userInitial} />

      {redeemBox && (
        <ConfirmDialog
          tone="accent"
          title={`¿Canjear ${redeemBox.label.toLowerCase()}?`}
          confirmLabel={`Canjear por ${redeemCost} pts`}
          busy={busy}
          onCancel={() => setConfirmRedeem(null)}
          onConfirm={async () => {
            await redeem(redeemBox.kind);
            setConfirmRedeem(null);
          }}
        >
          Se descontarán <strong className="text-white">{redeemCost} pts</strong> de tu saldo y te quedarán{' '}
          <strong className="text-white">{Math.max(0, points - redeemCost)} pts</strong>. Esta acción no se puede deshacer.
        </ConfirmDialog>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <AppSidebar active="recompensas" isAdmin={isAdmin} onNavigate={navigate} />

        <main className="ui-scale min-h-0 min-w-0 flex-1 overflow-y-auto px-[1.4vw] pb-8 pt-2">
          {/* ── Header: title left, points balance right ── */}
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
            <div className="flex items-center gap-[0.8vw]">
              <ModuleTitle>RECOMPENSAS</ModuleTitle>
              <TutorialHelp topics={['usoPuntos']} />
            </div>
            <div className="flex flex-wrap items-end gap-x-[clamp(12px,1.6vw,32px)]">
              <p
                role="status"
                aria-live="polite"
                className={`${TEXT_POINTS} pb-1 text-white`}
                style={{ ...MONO_BOLD, textShadow: '0 2px 26px #00ABDD' }}
              >
                {status === null ? (statusFailed ? 'puntos no disponibles' : 'cargando puntos…') : `${points} pts disponibles`}
              </p>
            </div>
          </div>

          {notice && (
            <p role="status" aria-live="polite" className="text-sm" style={{ color: notice.ok ? FIGMA.accent : '#ff6b6b' }}>
              {notice.text}
            </p>
          )}

          {/* ── Lootboxes ── */}
          <div className="mt-[clamp(8px,1.5vw,28px)] flex flex-wrap justify-center gap-x-[clamp(16px,2.5vw,48px)] gap-y-8">
            {LOOTBOXES.map((box) => (
              <LootboxCard
                key={box.kind}
                box={box}
                count={counts[box.kind]}
                points={points}
                cost={status?.costs?.[box.kind] ?? box.redeemCost}
                disabled={busy || !user}
                onOpen={() => open(box.kind)}
                onOpenAll={() => open(box.kind, counts[box.kind])}
                onRedeem={() => setConfirmRedeem(box.kind)}
              />
            ))}
          </div>

          {/* ── Inventory ── */}
          {/* One general point for lootboxes and inventory, on the INVENTARIO title row (right). */}
          <div className="mt-[clamp(16px,2.6vw,50px)] flex items-end justify-between gap-4">
            <ModuleTitle as="h2">INVENTARIO</ModuleTitle>
            <ReportButton scaled className="mb-1.5" context={{ module: 'recompensas', moduleLabel: 'Recompensas' }} />
          </div>

          <div className="mt-[clamp(8px,1vw,20px)] flex flex-col gap-[clamp(14px,2vw,38px)]">
            <InventorySection title="RETOS EXTRAS">
              <div className="grid grid-cols-2 gap-[clamp(8px,1.5vw,28px)] sm:grid-cols-4">
                {extraChallenges.map((item) => (
                  <ExtraChallengeItem key={item.id} item={item} />
                ))}
                {emptySlots(SLOT_COUNTS.extraChallenges, extraChallenges.length).map((i) => (
                  <InventorySlot key={i} label="Reto extra" className="aspect-[233/202]" />
                ))}
              </div>
            </InventorySection>

            <InventorySection title="ESTANDARTES">
              <div className="flex flex-col gap-[clamp(8px,1.4vw,26px)]">
                {inventory.banners.map((item) => (
                  <BannerItem key={item.id} item={item} isSelected={item.id === equipped.banners} onSelect={() => toggle('banners', item.id)} />
                ))}
                {emptySlots(SLOT_COUNTS.banners, inventory.banners.length).map((i) => (
                  <InventorySlot key={i} label="Estandarte" className="aspect-[1562/251] rounded-[clamp(28px,4.7vw,90px)]" />
                ))}
              </div>
            </InventorySection>

            <InventorySection title="INSIGNIAS">
              <div className="grid grid-cols-5 gap-[clamp(8px,2vw,40px)] px-[clamp(8px,2vw,40px)]">
                {inventory.badges.map((item) => (
                  <RoundRewardItem
                    key={item.id}
                    item={item}
                    art={item.id === CREATOR_BADGE.id ? <CreatorBadgeArt className="h-full w-full" /> : undefined}
                    isSelected={item.id === equipped.badges}
                    onSelect={() => toggle('badges', item.id)}
                  />
                ))}
                {emptySlots(SLOT_COUNTS.badges, inventory.badges.length).map((i) => (
                  <InventorySlot key={i} label="Insignia" className="aspect-square rounded-full" />
                ))}
              </div>
            </InventorySection>

            <InventorySection title="AVATAR">
              <div className="grid grid-cols-5 gap-[clamp(8px,2vw,40px)] px-[clamp(8px,2vw,40px)]">
                {inventory.avatars.map((item) => (
                  <RoundRewardItem
                    key={item.id}
                    item={item}
                    framed
                    isSelected={item.id === equipped.avatars}
                    onSelect={() => toggle('avatars', item.id)}
                  />
                ))}
                {emptySlots(SLOT_COUNTS.avatars, inventory.avatars.length).map((i) => (
                  <InventorySlot key={i} label="Avatar" className="aspect-square rounded-full" />
                ))}
              </div>
            </InventorySection>

            <InventorySection title="APODOS">
              <div className="grid grid-cols-2 gap-x-[clamp(8px,2vw,40px)] gap-y-[clamp(6px,1vw,20px)] px-[clamp(8px,2vw,40px)] sm:grid-cols-4">
                {inventory.nicknames.map((item) => (
                  <div key={item.id} className="h-[clamp(64px,4.8vw,100px)]">
                    <NicknameItem item={item} isSelected={item.id === equipped.nicknames} onSelect={() => toggle('nicknames', item.id)} />
                  </div>
                ))}
                {emptySlots(SLOT_COUNTS.nicknames, inventory.nicknames.length).map((i) => (
                  <div key={i} className="h-[clamp(64px,4.8vw,100px)]">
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
      {opening && <CrateOpeningOverlay kind={opening.kind} rewards={opening.rewards} onClose={() => setOpening(null)} />}
    </div>
  );
}
