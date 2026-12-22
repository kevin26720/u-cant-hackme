/**
 * The server draws what a chest gives and answers with an id; the frontend draws it from COSMETIC_POOL. If an id
 * of backend/internal/cosmetics/catalog.go is missing here, the reward would open with no artwork and never appear
 * in the inventory; if one of ours is missing there, the server would refuse to equip it. This test keeps both lists equal.
 *
 * The Go file is read from the backend folder (frontend-test.sh mounts it at /backend/internal/cosmetics).
 */
import fs from 'fs';
import path from 'path';
import { COSMETIC_POOL, CREATOR_BADGE, DEFAULT_NICKNAMES } from '@/components/rewards/cosmetics-catalog';

const FILE = path.resolve(__dirname, '../../../backend/internal/cosmetics/catalog.go');
const PUBLIC = path.resolve(__dirname, '../../public');

interface GoItem {
  id: string;
  category: 'avatar' | 'banner' | 'badge' | 'nickname';
  asset: string;
  label: string;
}

function goItems(): GoItem[] {
  const src = fs.readFileSync(FILE, 'utf8');
  const out: GoItem[] = [];
  for (const m of src.matchAll(/\b(avatar|banner|badge)\("([^"]+)",\s*"[^"]*",\s*\w+,\s*"([^"]*)"/g)) {
    out.push({ id: m[2], category: m[1] as GoItem['category'], asset: m[3], label: '' });
  }
  for (const m of src.matchAll(/\bnickname\("([^"]+)",\s*"[^"]*",\s*"([^"]+)"/g)) {
    out.push({ id: m[1], category: 'nickname', asset: '', label: m[2] });
  }
  return out;
}

const derived = new Set([CREATOR_BADGE.id, ...DEFAULT_NICKNAMES.map((n) => n.id)]); // not dropped: every account / the Creador status
const pool = [
  ...COSMETIC_POOL.avatars.map((r) => ({ id: r.id, category: 'avatar', asset: r.imageUrl, label: '' })),
  ...COSMETIC_POOL.banners.map((r) => ({ id: r.id, category: 'banner', asset: r.imageUrl, label: '' })),
  ...COSMETIC_POOL.badges.map((r) => ({ id: r.id, category: 'badge', asset: r.imageUrl, label: '' })),
  ...COSMETIC_POOL.nicknames.map((r) => ({ id: r.id, category: 'nickname', asset: '', label: r.label })),
];

describe('cosmetics catalog: backend (catalog.go) and frontend (COSMETIC_POOL)', () => {
  const go = goItems().filter((i) => !derived.has(i.id));

  it('reads the Go catalog', () => {
    expect(go.length).toBeGreaterThan(40);
  });

  it('has the same ids and categories on both sides', () => {
    const key = (i: { id: string; category: string }) => `${i.category}:${i.id}`;
    expect(pool.map(key).sort()).toEqual(go.map(key).sort());
  });

  it('uses the same artwork path and the same apodo text', () => {
    const byId = new Map(go.map((i) => [i.id, i]));
    for (const p of pool) {
      const g = byId.get(p.id);
      expect(g).toBeDefined();
      expect([p.id, g!.asset, g!.label]).toEqual([p.id, p.asset, p.label]);
    }
  });

  it('every artwork exists in public/', () => {
    for (const i of go) {
      if (i.asset) expect([i.id, fs.existsSync(path.join(PUBLIC, i.asset))]).toEqual([i.id, true]);
    }
  });
});
