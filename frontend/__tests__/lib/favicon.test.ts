import fs from 'fs';
import path from 'path';

// The tab icon is the head of the panther of the header (public/logo-pantera-cabeza.png), made with the Next.js file
// conventions of src/app (they add the <link rel="icon"> / apple-touch-icon tags, with a content hash for the cache).
const APP = path.join(__dirname, '..', '..', 'src', 'app');
const PUBLIC = path.join(__dirname, '..', '..', 'public');
const png = (f: string) => {
  const b = fs.readFileSync(path.join(APP, f));
  return { sig: b.subarray(0, 8).toString('hex'), w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25] };
};
const PNG_SIG = '89504e470d0a1a0a';

describe('favicon', () => {
  it('icon.png: the head on a transparent square (RGBA), sharp at the sizes a tab uses', () => {
    expect(png('icon.png')).toEqual({ sig: PNG_SIG, w: 64, h: 64, colorType: 6 });
  });

  it('favicon.ico holds the 16, 32 and 48 px versions', () => {
    const b = fs.readFileSync(path.join(APP, 'favicon.ico'));
    expect([b.readUInt16LE(0), b.readUInt16LE(2)]).toEqual([0, 1]); // reserved, type icon
    const n = b.readUInt16LE(4);
    const sizes = Array.from({ length: n }, (_, i) => b[6 + i * 16] || 256).sort((a, c) => a - c);
    expect(sizes).toEqual([16, 32, 48]);
  });

  it('apple-icon.png: 180 x 180 on the platform\'s dark blue (iOS turns transparency into black)', () => {
    expect(png('apple-icon.png')).toMatchObject({ sig: PNG_SIG, w: 180, h: 180, colorType: 2 });
  });

  it('the old empty public/favicon.ico is gone (it would clash with src/app/favicon.ico)', () => {
    expect(fs.existsSync(path.join(PUBLIC, 'favicon.ico'))).toBe(false);
    expect(fs.statSync(path.join(APP, 'favicon.ico')).size).toBeGreaterThan(1000);
  });

  it('the header still uses the same head, so the tab and the header show one identity', () => {
    expect(fs.existsSync(path.join(PUBLIC, 'logo-pantera-cabeza.png'))).toBe(true);
  });
});
