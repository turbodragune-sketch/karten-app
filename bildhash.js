// bildhash.js – Bild-Fingerabdruck einer Karte, gemeinsam genutzt von App (Browser) und Index-Skript (Node).
// So arbeiten auch die großen Scanner-Apps: nicht den Text lesen, sondern das Kartenbild als Ganzes
// mit einer Datenbank vergleichen. Das ist schnell und verträgt leichte Unschärfe.
//
// Ablauf: Karte auf 160×224 Pixel bringen -> Graustufen -> Bildbereich (Artwork) in ein 17×16 und 16×17
// Raster mitteln -> Helligkeitsverläufe als Bits (dHash waagerecht + senkrecht) = 512 Bit = 64 Byte.
// Vergleich: Anzahl unterschiedlicher Bits (Hamming-Abstand). 0 = gleich, ~256 = zufällig.

export const W = 160, H = 224;
export const BITS = 512, WORDS = 16;

// Artwork-Bereich je Kartenart (links, oben, rechts, unten als Anteil der Karte)
export const REGIONS = {
  pokemon: [0.08, 0.1, 0.92, 0.52],
  pokemonjp: [0.08, 0.1, 0.92, 0.52],
  mtg: [0.08, 0.11, 0.92, 0.56],
  yugioh: [0.12, 0.18, 0.88, 0.69],
  // Pokémon-Basis-Energien: fast nur Symbol und Rahmen -> ganze Karte vergleichen (eigener kleiner Index)
  pkenergie: [0.05, 0.05, 0.95, 0.95],
  default: [0.06, 0.08, 0.94, 0.62],
};
export const regionOf = (game) => REGIONS[game] || REGIONS.default;

// rgba oder rgb (step 4/3) in Graustufen W×H
export function toGray(px, step = 4) {
  const g = new Float32Array(W * H);
  for (let i = 0, j = 0; j < g.length; i += step, j++) g[j] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  return g;
}

// Flächenmittel eines Bereichs auf ein gw×gh Raster (deterministisch, unabhängig vom Browser)
function grid(gray, [l, t, r, b], gw, gh) {
  const x0 = l * W, y0 = t * H, cw = ((r - l) * W) / gw, ch = ((b - t) * H) / gh;
  const out = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const ax = x0 + gx * cw, ay = y0 + gy * ch, bx = ax + cw, by = ay + ch;
    let s = 0, n = 0;
    for (let y = Math.floor(ay); y < Math.ceil(by); y++) {
      const wy = Math.min(by, y + 1) - Math.max(ay, y); if (wy <= 0 || y < 0 || y >= H) continue;
      for (let x = Math.floor(ax); x < Math.ceil(bx); x++) {
        const wx = Math.min(bx, x + 1) - Math.max(ax, x); if (wx <= 0 || x < 0 || x >= W) continue;
        s += gray[y * W + x] * wx * wy; n += wx * wy;
      }
    }
    out[gy * gw + gx] = n ? s / n : 0;
  }
  return out;
}

export function hashGray(gray, region) {
  const h = new Uint32Array(WORDS);
  const a = grid(gray, region, 17, 16), b = grid(gray, region, 16, 17);
  let bit = 0;
  const set = (v) => { if (v) h[bit >> 5] |= 1 << (bit & 31); bit++; };
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(a[y * 17 + x] < a[y * 17 + x + 1]);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(b[y * 16 + x] < b[(y + 1) * 16 + x]);
  return h;
}

export function popcount(v) { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0xf0f0f0f) * 0x1010101) >>> 24; }

// Bester und zweitbester Treffer (zweitbester: anderer Name) für einen oder mehrere Fingerabdrücke
export function search(index, queries, k = 5) {
  const { hashes, n } = index; const top = [];
  for (let i = 0; i < n; i++) {
    const o = i * WORDS; let best = BITS;
    for (const q of queries) {
      let d = 0;
      for (let w = 0; w < WORDS && d < best; w++) d += popcount(hashes[o + w] ^ q[w]);
      if (d < best) best = d;
    }
    if (top.length < k * 4 || best < top[top.length - 1].d) {
      top.push({ i, d: best }); top.sort((x, y) => x.d - y.d); if (top.length > k * 4) top.pop();
    }
  }
  return top;
}

// Index-Datei <-> Speicher
export function encodeHashes(list) { // list: Uint32Array[]
  const buf = new Uint8Array(list.length * WORDS * 4);
  list.forEach((h, i) => buf.set(new Uint8Array(h.buffer, h.byteOffset, WORDS * 4), i * WORDS * 4));
  return buf;
}
export function decodeIndex(json) {
  const bin = typeof atob === 'function' ? Uint8Array.from(atob(json.h), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(json.h, 'base64'));
  return { ...json, hashes: new Uint32Array(bin.buffer, bin.byteOffset, bin.length / 4), n: json.ids.length };
}

// Mögliche Lagen der Karte im Kamera-Ausschnitt (Rahmen + Rand: 12 % breiter, 8 % höher als der Rahmen).
// Die Karte füllt den Rahmen selten genau, daher mehrere Größen und Verschiebungen probieren.
export const MARGIN_X = 0.06, MARGIN_Y = 0.04;
export function boxes(cw, ch) {
  const gw = cw / (1 + 2 * MARGIN_X), gh = ch / (1 + 2 * MARGIN_Y);
  const out = [];
  for (const s of [0.84, 0.92, 1.0]) for (const dx of [-0.04, 0, 0.04]) for (const dy of [-0.035, 0, 0.035]) {
    const w = gw * s, h = gh * s;
    out.push([(cw - w) / 2 + dx * cw, (ch - h) / 2 + dy * ch, w, h]);
  }
  return out;
}

// Zweistufige Suche: grob über alle Karten mit 27 Lagen, dann um die beste Lage fein nachjustieren,
// aber nur noch gegen die besten Kandidaten. getGray([x,y,w,h]) liefert das Graubild (W×H) eines Ausschnitts.
// searchFn (optional): grobe Suche woanders rechnen lassen, z.B. im Web Worker (Cardmarket-Scanner)
export async function matchCrop(index, getGray, cw, ch, region, searchFn) {
  const bx = boxes(cw, ch);
  const qs = []; for (const b of bx) qs.push(hashGray(await getGray(b), region));
  const coarse = (searchFn && (await searchFn(qs, 8).catch(() => null))) || search(index, qs, 8);
  if (!coarse.length) return [];
  // beste Lage für den besten Kandidaten finden
  const o = coarse[0].i * WORDS; let bi = 0, bd = BITS;
  qs.forEach((q, k) => { let d = 0; for (let w = 0; w < WORDS; w++) d += popcount(index.hashes[o + w] ^ q[w]); if (d < bd) { bd = d; bi = k; } });
  const [x, y, w, h] = bx[bi]; const fine = [];
  for (const s of [0.96, 1, 1.04]) for (const dx of [-0.02, 0, 0.02]) for (const dy of [-0.015, 0, 0.015]) {
    const nw = w * s, nh = h * s; fine.push([x + (w - nw) / 2 + dx * cw, y + (h - nh) / 2 + dy * ch, nw, nh]);
  }
  const fq = []; for (const b of fine) fq.push(hashGray(await getGray(b), region));
  // Feinsuche nur unter den groben Kandidaten
  const res = coarse.map(({ i, d }) => {
    let best = d; const oo = i * WORDS;
    for (const q of fq) { let dd = 0; for (let ww = 0; ww < WORDS && dd < best; ww++) dd += popcount(index.hashes[oo + ww] ^ q[ww]); if (dd < best) best = dd; }
    return { i, d: best };
  }).sort((a, b) => a.d - b.d);
  return res;
}
