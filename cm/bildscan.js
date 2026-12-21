// bildscan.js – kompletter Bildabgleich eines Kamerabilds: Karte finden, gerade ziehen, Fingerabdruck, Datenbank.
// Läuft im Web Worker (bildsuche.worker.js), notfalls im Vordergrund, und in Node für den Selbsttest.
//
// Eingabe: kleines RGBA-Bild (ca. 240 px breit) rund um den Rahmen, inner = Rahmen darin [x, y, w, h].
// 1. Kartenrand suchen (kartenrand.js) -> bis zu 4 mögliche Lagen, jede entzerrt + leicht verschoben gehasht
// 2. findet sich kein Rand: wie bisher feste Ausschnitte im Rahmen probieren
// 3. grobe Suche über alle Karten, dann Feinsuche um die beste Lage nur gegen die besten Kandidaten

import { W, H, WORDS, BITS, toGray, hashGray, search, popcount, boxes } from './bildhash.js';
import { findCards, warpGray, jitterQuads, flipQuad, homography } from './kartenrand.js';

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
  const quads = findCards(g, w, h, 5, c);
  return { g, w, h, inner, quads, px };
}

// Ecken um den Mittelpunkt skalieren (Karte in einer Hülle: gefunden wird oft der Hüllenrand, die Karte ist 3–7 % kleiner)
const scaleQuad = (q, f) => { const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4; return q.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f]); };

function queriesFor(fr, region) {
  const qs = [], src = [], edge = [];
  const add = (q, isEdge) => { qs.push(hashGray(warpGray(fr.g, fr.w, fr.h, q, W, H, region), region)); src.push(q); edge.push(isEdge); };
  fr.quads.forEach((cq, n) => {
    if (n === 0) { for (const q of jitterQuads(cq.quad, 0.012)) add(q, true); add(scaleQuad(cq.quad, 0.955), true); add(scaleQuad(cq.quad, 0.925), true); }
    else { add(cq.quad, true); add(scaleQuad(cq.quad, 0.95), true); }
  });
  if (fr.quads.length) add(flipQuad(fr.quads[0].quad), true); // auf dem Kopf liegende Karte
  // Absicherung (z.B. dunkle Karte auf dunkler Unterlage, Rand nicht sichtbar): feste Ausschnitte im Rahmen
  const [ix, iy, iw, ih] = fr.inner;
  const bx = boxes(iw, ih).filter((_, k) => fr.quads.length ? k % 3 === 1 : true); // mit Rand: 9 statt 27
  for (const [x, y, bw, bh] of bx) add([[ix + x, iy + y], [ix + x + bw, iy + y], [ix + x + bw, iy + y + bh], [ix + x, iy + y + bh]], false);
  return { qs, src, edge };
}

// mittlere Farbe der Kartenmitte (30–70 % breit, 30–60 % hoch) im Kamerabild, über die Kartenecken entzerrt
function centerColor(fr, quad) {
  const m = homography(quad, W, H); if (!m || !fr.px) return null;
  let r = 0, g = 0, b = 0, n = 0;
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
    const u = W * (0.3 + 0.4 * (i + 0.5) / 8), v = H * (0.3 + 0.3 * (j + 0.5) / 8), z = m[6] * u + m[7] * v + 1;
    const x = Math.round((m[0] * u + m[1] * v + m[2]) / z), y = Math.round((m[3] * u + m[4] * v + m[5]) / z);
    if (x < 0 || y < 0 || x >= fr.w || y >= fr.h) continue;
    const o = (y * fr.w + x) * 4; r += fr.px[o]; g += fr.px[o + 1]; b += fr.px[o + 2]; n++;
  }
  return n ? [r / n, g / n, b / n] : null;
}
// Farbabstand unabhängig von der Helligkeit des Raums: Farbanteile + relative Helligkeit
function colorPenalty(a, b) {
  const sa = a[0] + a[1] + a[2] + 1, sb = b[0] + b[1] + b[2] + 1;
  const dc = Math.hypot(a[0] / sa - b[0] / sb, a[1] / sa - b[1] / sb, a[2] / sa - b[2] / sb);
  const dl = Math.abs(Math.log(sa / sb));
  return Math.round(350 * dc + 45 * dl);
}

// Fingerabdrücke fast ohne Struktur (glatte Fläche, leere Tischplatte) passen zufällig zu schlichten Karten: weglassen
const bitsOf = (q) => { let n = 0; for (let w = 0; w < WORDS; w++) n += popcount(q[w]); return n; };
export function scanIndex(fr, index, region, k = 8) {
  const all = queriesFor(fr, region), qs = [], src = [], edge = [];
  all.qs.forEach((q, n) => { const b = bitsOf(q); if (b >= 90 && b <= BITS - 90) { qs.push(q); src.push(all.src[n]); edge.push(all.edge[n]); } });
  // Karte mit Rand gefunden, aber fast ohne Bildstruktur (z.B. Basis-Energie: großes Symbol auf glatter Fläche).
  // Dann gleich die Texterkennung ranlassen, statt zu warten (lowTex).
  const lowTex = fr.quads.length > 0 && bitsOf(all.qs[0]) < 90 || (fr.quads.length > 0 && bitsOf(all.qs[0]) > BITS - 90);
  if (!qs.length) return { top: [], quad: lowTex ? fr.quads[0].quad : null, found: lowTex, lowTex };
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
  });
  // Index mit Farben (Basis-Energien): gleiche Gestaltung, nur die Farbe verrät den Typ -> Farbabstand dazurechnen
  const cols = index.c || index.cols;
  if (cols) { const cc = centerColor(fr, quad); if (cc) for (const t of top) t.d += colorPenalty(cc, cols[t.i]); }
  top.sort((a, b) => a.d - b.d);
  // found: die beste Lage stammt vom gefundenen Kartenrand (nicht von den festen Ausschnitten)
  return { top, quad, found: edge[bi], lowTex };
}
