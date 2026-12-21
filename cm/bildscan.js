// bildscan.js – kompletter Bildabgleich eines Kamerabilds: Karte finden, gerade ziehen, Fingerabdruck, Datenbank.
// Läuft im Web Worker (bildsuche.worker.js), notfalls im Vordergrund, und in Node für den Selbsttest.
//
// Eingabe: kleines RGBA-Bild (ca. 240 px breit) rund um den Rahmen, inner = Rahmen darin [x, y, w, h].
// 1. Kartenrand suchen (kartenrand.js) -> bis zu 4 mögliche Lagen, jede entzerrt + leicht verschoben gehasht
// 2. findet sich kein Rand: wie bisher feste Ausschnitte im Rahmen probieren
// 3. grobe Suche über alle Karten, dann Feinsuche um die beste Lage nur gegen die besten Kandidaten

import { W, H, WORDS, BITS, toGray, hashGray, search, popcount, boxes } from './bildhash.js';
import { findCards, warpGray, jitterQuads, flipQuad } from './kartenrand.js';

export function grayChroma(px, w, h) {
  const g = new Float32Array(w * h), c = new Float32Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) {
    const r = px[i], gg = px[i + 1], b = px[i + 2];
    g[j] = 0.299 * r + 0.587 * gg + 0.114 * b;
    c[j] = (r + gg) * 0.5 - b; // Gelb-Blau: trennt gelbe/goldene Ränder vom Tisch
  }
  return { g, c };
}

// fester Ausschnitt (x, y, w, h) des Graubilds -> W×H (Flächenmittel, wie toGray nach drawImage)
function cropGray(gray, sw, sh, [x, y, w, h], region) {
  return warpGray(gray, sw, sh, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], W, H, region);
}

// Lagen, Hashes und Herkunft für ein Bild berechnen (unabhängig vom Spiel bis auf die Artwork-Region)
export function prepareFrame(px, w, h, inner) {
  const { g, c } = grayChroma(px, w, h);
  const quads = findCards(g, w, h, 4, c);
  return { g, w, h, inner, quads };
}

function queriesFor(fr, region) {
  const qs = [], src = [];
  if (fr.quads.length) {
    fr.quads.forEach((cq, n) => {
      const list = n === 0 ? jitterQuads(cq.quad, 0.012) : [cq.quad];
      for (const q of list) { qs.push(hashGray(warpGray(fr.g, fr.w, fr.h, q, W, H, region), region)); src.push(q); }
    });
    // auf dem Kopf liegende Karte
    const f = flipQuad(fr.quads[0].quad); qs.push(hashGray(warpGray(fr.g, fr.w, fr.h, f, W, H, region), region)); src.push(f);
  }
  // Rückfall (und Absicherung): feste Ausschnitte im Rahmen wie bisher, aber weniger
  const [ix, iy, iw, ih] = fr.inner;
  const bx = boxes(iw, ih).filter((_, k) => fr.quads.length ? k % 9 === 4 : true); // mit Rand: nur die mittigen 3 Größen
  for (const [x, y, bw, bh] of bx) {
    const q = [[ix + x, iy + y], [ix + x + bw, iy + y], [ix + x + bw, iy + y + bh], [ix + x, iy + y + bh]];
    qs.push(hashGray(cropGray(fr.g, fr.w, fr.h, [ix + x, iy + y, bw, bh], region), region)); src.push(q);
  }
  return { qs, src };
}

// index: { hashes, n } ; searchFn optional (z.B. anderer Thread). Ergebnis: { top: [{i, d}], quad, byQuad }
// Fingerabdrücke fast ohne Struktur (glatte Fläche, leere Tischplatte) passen zufällig zu schlichten Karten: weglassen
const bitsOf = (q) => { let n = 0; for (let w = 0; w < WORDS; w++) n += popcount(q[w]); return n; };
export function scanIndex(fr, index, region, k = 8) {
  const all = queriesFor(fr, region), qs = [], src = [];
  all.qs.forEach((q, n) => { const b = bitsOf(q); if (b >= 90 && b <= BITS - 90) { qs.push(q); src.push(all.src[n]); } });
  if (!qs.length) return { top: [], quad: null };
  const coarse = search(index, qs, k);
  if (!coarse.length) return { top: [], quad: null };
  // welche Lage passt am besten zum besten Kandidaten?
  const o = coarse[0].i * WORDS; let bi = 0, bd = BITS;
  qs.forEach((q, n) => { let d = 0; for (let w = 0; w < WORDS; w++) d += popcount(index.hashes[o + w] ^ q[w]); if (d < bd) { bd = d; bi = n; } });
  const quad = src[bi];
  // Feinsuche: um diese Lage herum fein verschieben/skalieren, nur gegen die groben Kandidaten
  const fq = [...jitterQuads(quad, 0.006), ...jitterQuads(quad, 0.02).slice(1)].map((q) => hashGray(warpGray(fr.g, fr.w, fr.h, q, W, H, region), region));
  const top = coarse.map(({ i, d }) => {
    let best = d; const oo = i * WORDS;
    for (const q of fq) { let dd = 0; for (let w = 0; w < WORDS && dd < best; w++) dd += popcount(index.hashes[oo + w] ^ q[w]); if (dd < best) best = dd; }
    return { i, d: best };
  }).sort((a, b) => a.d - b.d);
    // found: die beste Lage stammt vom gefundenen Kartenrand (nicht von den festen Ausschnitten)
  const nFix = fr.quads.length ? 3 : 27;
  return { top, quad, found: fr.quads.length > 0 && all.src.indexOf(quad) < all.qs.length - nFix };
}
