import { getAllNodes } from '@/components/skill-tree/data';
import { CHALLENGE_INTROS, START_LINE, introDescription } from '@/components/skill-tree/challenge-intros';

const nodes = getAllNodes();
const official = nodes.filter((n) => n.templateSlug);

/**
 * Anti-spoiler rule of the introductions: they say what the challenge asks, never how to get it. These fragments are
 * what a hint, a command, a tool or a payload would leave behind; none may appear in a short or in a long description.
 */
const SPOILERS = [
  /CTF\{/i, /`/, /\$ /, /\.\.\//, /<script/i, /union select/i, /' or /i, /payload/i, /sudo /i, /curl /i, /\bsh\b/, /bash/i,
  /sha256sum/i, /strings /i, /wireshark/i, /tshark/i, /hashcat/i, /john the ripper/i, /nmap/i, /gobuster/i, /burp/i, /sqlmap/i,
  /openssl/i, /python/i, /cyberchef/i, /pista:/i, /solución:/i, /robots\.txt/i, /\/etc\/|\/root\/|\/flag\.txt/i,
];

describe('challenge texts (short description + introduction)', () => {
  it('every official challenge has both texts, and the map has the 52 labs', () => {
    expect(official).toHaveLength(52);
    for (const n of official) {
      expect(n.description.trim().length).toBeGreaterThan(20);
      expect(n.introDescription).toBeTruthy();
    }
    // no catalog entry is left without a node
    expect(Object.keys(CHALLENGE_INTROS).sort()).toEqual(official.map((n) => n.templateSlug as string).sort());
  });

  it('the short description is a single paragraph, in sentence case, ending in a full stop', () => {
    for (const n of official) {
      const d = n.description;
      expect(d).not.toContain('\n');
      expect(d.length).toBeLessThanOrEqual(200);
      expect(d[0]).toBe(d[0].toUpperCase());
      expect(d.trim().endsWith('.')).toBe(true);
    }
  });

  it('the introduction has three paragraphs (context, objective, where to start), longer than the short description', () => {
    for (const n of official) {
      const parts = (n.introDescription as string).split('\n\n');
      expect(parts).toHaveLength(3);
      for (const p of parts) {
        expect(p).not.toContain('\n');
        expect(p[0]).toBe(p[0].toUpperCase());
        expect(p.trim().endsWith('.')).toBe(true);
      }
      expect((n.introDescription as string).length).toBeGreaterThan(n.description.length * 2);
      expect((n.introDescription as string).length).toBeLessThanOrEqual(900);
      // the second paragraph states the objective
      expect(parts[1]).toMatch(/\bmeta\b|\bobjetivo\b/i);
      // the last one says where to start, by delivery mode
      expect(parts[2]).toBe(START_LINE[CHALLENGE_INTROS[n.templateSlug as string].delivery]);
    }
  });

  it('keeps both texts free of hints, commands, tools, payloads, exact paths and the flag format', () => {
    for (const n of official) {
      for (const text of [n.description, n.introDescription as string]) {
        for (const re of SPOILERS) expect({ slug: n.templateSlug, text, re: String(re), hit: re.test(text) }).toMatchObject({ hit: false });
      }
    }
  });

  it('the two texts of a challenge are different', () => {
    for (const n of official) expect(n.introDescription).not.toBe(n.description);
  });

  it('a lab with no entry (community challenge) has no introduction and the view falls back to its description', () => {
    expect(introDescription(undefined)).toBeUndefined();
    expect(introDescription('a-community-lab')).toBeUndefined();
  });

  it.each([
    ['forense', 'tree-cadena-de-custodia'],
    ['cripto', 'tree-xor-bit-a-bit'],
    ['web', 'idor-user-vault'],
  ])('an example of the %s branch is complete', (branch, slug) => {
    const n = nodes.find((x) => x.templateSlug === slug)!;
    expect(n.branch).toBe(branch);
    expect(n.description).toMatch(/\.$/);
    expect(n.introDescription!.split('\n\n')).toHaveLength(3);
  });
});
