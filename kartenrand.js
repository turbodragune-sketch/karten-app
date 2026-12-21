// kartenrand.js – findet die Karte im Kamerabild und zieht sie gerade (wie die großen Scanner-Apps).
// Läuft im Browser und in Node (Tests), ohne Bibliotheken.
//
// Warum: Der Bild-Fingerabdruck (bildhash.js) vergleicht die ganze Karte mit der Datenbank. Das klappt nur,
// wenn das Kamerabild genau die Karte zeigt. In der Hand liegt die Karte aber kleiner, schief oder
// verdreht im Rahmen. Darum zuerst die vier Kartenkanten suchen, die Ecken berechnen und die Karte
// perspektivisch auf das Datenbank-Format entzerren. Danach passt der Fingerabdruck fast wie beim Original.
//
// Ablauf: Graubild (~200 px breit) glätten -> Helligkeitskanten (Sobel) -> je Seite die stärksten
// geraden Kanten suchen (eingeschränkte Hough-Suche: Linie über Anfangs- und Endpunkt) ->
// Kombinationen der besten Kanten prüfen (Seitenverhältnis einer Karte 63×88 mm, Größe) -> 4 Ecken.

export const CARD_ASPECT = 63 / 88;

function blur(g, w, h) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const r = y * w; for (let x = 0; x < w; x++) { const a = x > 0 ? x - 1 : x, b = x < w - 1 ? x + 1 : x; t[r + x] = (g[r + a] + 2 * g[r + x] + g[r + b]) * 0.25; } }
  for (let y = 0; y < h; y++) { const a = (y > 0 ? y - 1 : y) * w, m = y * w, b = (y < h - 1 ? y + 1 : y) * w; for (let x = 0; x < w; x++) o[m + x] = (t[a + x] + 2 * t[m + x] + t[b + x]) * 0.25; }
  return o;
}

// Signierte Kantenstärke entlang einer Linie. vertical: x = a + (b-a)*y/(h-1), Wert gx; sonst y = a + (b-a)*x/(w-1), Wert gy.
// Gewertet wird |Summe|: eine echte Kartenkante hat überall dieselbe Richtung (hell->dunkel), Muster heben sich auf.
function lineScore(G, w, h, a, b, vertical) {
  // Anteil der Punkte mit deutlicher Kante in derselben Richtung (Abdeckung) + mittlere Stärke.
  // Die Abdeckung bevorzugt den durchgehenden äußeren Kartenrand vor kontrastreichen Linien im Inneren.
  let s = 0, pos = 0, neg = 0, n = 0;
  if (vertical) { const k = (b - a) / (h - 1); for (let y = 1; y < h - 1; y++) { const x = Math.round(a + k * y); if (x > 0 && x < w - 1) { const v = G[y * w + x]; s += v; if (v > EDGE_T) pos++; else if (v < -EDGE_T) neg++; n++; } } }
  else { const k = (b - a) / (w - 1); for (let x = 1; x < w - 1; x++) { const y = Math.round(a + k * x); if (y > 0 && y < h - 1) { const v = G[y * w + x]; s += v; if (v > EDGE_T) pos++; else if (v < -EDGE_T) neg++; n++; } } }
  if (!n) return 0;
  return (s > 0 ? pos : neg) / n + Math.min(1, Math.abs(s) / n / 200);
}
const EDGE_T = 24;

// beste Linien einer Seite: grob (Schritt 2), dann fein um die besten Kandidaten; Nicht-Maxima unterdrücken.
// Behalten werden die stärksten Linien und zusätzlich die äußersten noch kräftigen: Textzeilen und Innenrahmen
// sind oft stärker als der Kartenrand, liegen aber weiter innen. outer: +1 = größere Koordinate ist außen.
function bestLines(G, w, h, lo, hi, vertical, outer, keep = 8, extra = 4) {
  const cand = [];
  for (let a = lo; a <= hi; a += 2) for (let b = lo; b <= hi; b += 2) {
    if (Math.abs(a - b) > (vertical ? w : h) * 0.3) continue; // höchstens ~17° schräg
    cand.push({ a, b, s: lineScore(G, w, h, a, b, vertical) });
  }
  cand.sort((x, y) => y.s - x.s);
  const pool = [];
  for (const c of cand) {
    if (pool.some((o) => Math.abs(o.a + o.b - c.a - c.b) < 8 && Math.abs(o.a - o.b - c.a + c.b) < 10)) continue;
    let best = c; // fein nachjustieren
    for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) {
      const a = c.a + da, b = c.b + db; if (a < lo || b < lo || a > hi || b > hi) continue;
      const s = lineScore(G, w, h, a, b, vertical); if (s > best.s) best = { a, b, s };
    }
    pool.push(best); if (pool.length >= 30) break;
  }
  if (!pool.length) return pool;
  const out = pool.slice(0, keep);
  const strong = pool.filter((c) => c.s >= 0.45 * pool[0].s && !out.includes(c)).sort((x, y) => outer * (y.a + y.b - x.a - x.b));
  return out.concat(strong.slice(0, extra));
}

// Schnittpunkt einer senkrechten Linie x = a + (b-a)*y/(h-1) mit einer waagerechten y = c + (d-c)*x/(w-1)
function cross(v, hz, w, h) {
  const kv = (v.b - v.a) / (h - 1), kh = (hz.b - hz.a) / (w - 1);
  // x = v.a + kv*y, y = hz.a + kh*x  ->  x = v.a + kv*(hz.a + kh*x)
  const x = (v.a + kv * hz.a) / (1 - kv * kh);
  return [x, hz.a + kh * x];
}
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

// gray: Graubild (Float32Array oder ähnlich) w×h. Ergebnis: bis zu k mögliche Kartenlagen
// [{ quad: [TL, TR, BR, BL], score }], beste zuerst (leer, wenn nichts Kartenförmiges da ist).
// Mehrere Lagen, weil ein kräftiger Innenrahmen manchmal stärker ist als der Kartenrand: welche Lage stimmt,
// entscheidet danach der Bildvergleich (die richtige passt viel besser zur Datenbank).
// chroma (optional): Farbkanal gleicher Größe, z.B. Gelb-Blau. Hilft bei gelbem Rand auf hellem Tisch.
export function findCards(gray, w, h, k = 5, chroma = null) {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (const [ch, f] of chroma ? [[gray, 1], [chroma, 1.5]] : [[gray, 1]]) {
    const g = blur(blur(ch, w, h), w, h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const ax = f * ((g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - 1] + g[i + w - 1]));
      const ay = f * ((g[i + w - 1] + 2 * g[i + w] + g[i + w + 1]) - (g[i - w - 1] + 2 * g[i - w] + g[i - w + 1]));
      // je Punkt der deutlichere Kanal; entlang einer Kante treffen dieselben Flächen aufeinander, die Richtung bleibt gleich
      if (Math.abs(ax) > Math.abs(gx[i])) gx[i] = ax;
      if (Math.abs(ay) > Math.abs(gy[i])) gy[i] = ay;
    }
  }
  const mx = Math.round(w * 0.42), my = Math.round(h * 0.4);
  const L = bestLines(gx, w, h, 1, mx, true, -1), R = bestLines(gx, w, h, w - 2 - mx, w - 2, true, 1);
  const T = bestLines(gy, w, h, 1, my, false, -1), B = bestLines(gy, w, h, h - 2 - my, h - 2, false, 1);
  if (!L.length || !R.length || !T.length || !B.length) return [];
  const top = Math.max(L[0].s, R[0].s, T[0].s, B[0].s) || 1;
  const all = [];
  for (const l of L) for (const r of R) for (const t of T) for (const b of B) {
    const tl = cross(l, t, w, h), tr = cross(r, t, w, h), br = cross(r, b, w, h), bl = cross(l, b, w, h);
    const wd = (dist(tl, tr) + dist(bl, br)) / 2, ht = (dist(tl, bl) + dist(tr, br)) / 2;
    if (wd < w * 0.35 || ht < h * 0.35) continue;
    const asp = wd / ht, dev = Math.abs(Math.log(asp / CARD_ASPECT));
    if (dev > 0.13) continue; // kein Kartenformat (z.B. Bildrahmen innen)
    // gegenüberliegende Seiten etwa gleich lang (sonst zu starke Schräglage = Fehlgriff)
    const skew = Math.abs(Math.log(dist(tl, tr) / dist(bl, br))) + Math.abs(Math.log(dist(tl, bl) / dist(tr, br)));
    if (skew > 0.35) continue;
    const edge = (l.s + r.s + t.s + b.s) / (4 * top);
    const area = (wd * ht) / (w * h);
    // Kantenstärke zählt am meisten; etwas Bonus für größere Fläche (äußerer Kartenrand statt Innenrahmen)
    const score = edge - 1.5 * dev - 0.4 * skew + 2.5 * area;
    all.push({ quad: [tl, tr, br, bl], score, size: Math.sqrt(wd * ht) });
  }
  all.sort((a, b) => b.score - a.score);
  const out = [];
  for (const c of all) {
    // nur deutlich verschiedene Lagen behalten
    if (out.some((o) => Math.max(...o.quad.map((p, i) => dist(p, c.quad[i]))) < 0.03 * c.size)) continue;
    out.push(c); if (out.length >= k) break;
  }
  return out;
}
export const findCard = (gray, w, h, chroma) => findCards(gray, w, h, 1, chroma)[0] || null;

// Homographie: Zielrechteck (0..W, 0..H) -> Viereck quad im Quellbild
export function homography(quad, W, H) {
  const src = [[0, 0], [W, 0], [W, H], [0, H]];
  const A = [], bb = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = src[i], [x, y] = quad[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); bb.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); bb.push(y);
  }
  // Gauß-Elimination
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [bb[c], bb[p]] = [bb[p], bb[c]];
    const d = A[c][c]; if (Math.abs(d) < 1e-12) return null;
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / d; if (!f) continue; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; bb[r] -= f * bb[c]; }
  }
  return bb.map((v, i) => v / A[i][i]);
}

// Karte entzerren: Graubild (sw×sh) -> W×H. region [l, t, r, b] (Anteile): nur diesen Teil berechnen (schneller,
// der Fingerabdruck liest nur das Artwork). fine: je Zielpunkt 2×2 Unterpunkte mitteln (glatter, 4× langsamer).
export function warpGray(gray, sw, sh, quad, W, H, region = null, fine = false) {
  const m = homography(quad, W, H); if (!m) return new Float32Array(W * H);
  const out = new Float32Array(W * H);
  const u0 = region ? Math.max(0, Math.floor(region[0] * W) - 2) : 0, u1 = region ? Math.min(W, Math.ceil(region[2] * W) + 2) : W;
  const v0 = region ? Math.max(0, Math.floor(region[1] * H) - 2) : 0, v1 = region ? Math.min(H, Math.ceil(region[3] * H) + 2) : H;
  const offs = fine ? [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] : [[0.5, 0.5]];
  const xm = sw - 1.001, ym = sh - 1.001, f = 1 / offs.length;
  for (let v = v0; v < v1; v++) for (let u = u0; u < u1; u++) {
    let s = 0;
    for (const [du, dv] of offs) {
      const uu = u + du, vv = v + dv, z = m[6] * uu + m[7] * vv + 1;
      let x = (m[0] * uu + m[1] * vv + m[2]) / z, y = (m[3] * uu + m[4] * vv + m[5]) / z;
      if (x < 0) x = 0; else if (x > xm) x = xm;
      if (y < 0) y = 0; else if (y > ym) y = ym;
      const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * sw + xi;
      s += (gray[i] * (1 - fx) + gray[i + 1] * fx) * (1 - fy) + (gray[i + sw] * (1 - fx) + gray[i + sw + 1] * fx) * fy;
    }
    out[v * W + u] = s * f;
  }
  return out;
}

// Farb-Entzerrung für die Texterkennung: RGBA-Daten (sw×sh) -> ImageData-artiges {data, width, height}
export function warpRgba(px, sw, sh, quad, W, H) {
  const m = homography(quad, W, H); if (!m) return null;
  const out = new Uint8ClampedArray(W * H * 4);
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
    const uu = u + 0.5, vv = v + 0.5, z = m[6] * uu + m[7] * vv + 1;
    let x = (m[0] * uu + m[1] * vv + m[2]) / z, y = (m[3] * uu + m[4] * vv + m[5]) / z;
    x = Math.min(sw - 1.001, Math.max(0, x)); y = Math.min(sh - 1.001, Math.max(0, y));
    const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = (yi * sw + xi) * 4, j = (v * W + u) * 4, r = sw * 4;
    for (let c = 0; c < 3; c++) out[j + c] = (px[i + c] * (1 - fx) + px[i + 4 + c] * fx) * (1 - fy) + (px[i + r + c] * (1 - fx) + px[i + r + 4 + c] * fx) * fy;
    out[j + 3] = 255;
  }
  return { data: out, width: W, height: H };
}

// kleine Abwandlungen der gefundenen Ecken (falls eine Kante um 1–2 Pixel daneben liegt)
export function jitterQuads(quad, k = 0.012) {
  const cx = quad.reduce((s, p) => s + p[0], 0) / 4, cy = quad.reduce((s, p) => s + p[1], 0) / 4;
  const wd = dist(quad[0], quad[1]), ht = dist(quad[0], quad[3]);
  const out = [quad];
  for (const s of [1 - k * 1.5, 1 + k * 1.5]) out.push(quad.map(([x, y]) => [cx + (x - cx) * s, cy + (y - cy) * s]));
  for (const [dx, dy] of [[k, 0], [-k, 0], [0, k], [0, -k]]) out.push(quad.map(([x, y]) => [x + dx * wd, y + dy * ht]));
  return out;
}
// Karte steht auf dem Kopf: Ecken um 180° drehen
export const flipQuad = (q) => [q[2], q[3], q[0], q[1]];
