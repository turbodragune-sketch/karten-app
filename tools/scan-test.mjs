#!/usr/bin/env node
// scan-test.mjs – misst die Bilderkennung mit echten Kartenbildern unter Handy-Bedingungen:
// Karte kleiner/größer als der Rahmen, verschoben, gedreht (bis 12°), schräg gehalten, verschiedene Unterlagen,
// unscharf, andere Helligkeit, Lichtreflex, JPEG. Vergleicht den alten Ablauf (feste Ausschnitte im Rahmen)
// mit dem neuen (Kartenrand finden, gerade ziehen). Läuft als GitHub Action (Kartenbilder sind dort erreichbar).
//
// Aufruf: node tools/scan-test.mjs [anzahl] [spiele...]   (braucht: npm i sharp)

import sharp from 'sharp';
import { W, H, decodeIndex, regionOf, matchCrop, MARGIN_X, MARGIN_Y } from '../bildhash.js';
import { homography } from '../kartenrand.js';
import { prepareFrame, scanIndex } from '../bildscan.js';
import { SOURCES, bytes, grayOf } from './bild-index.mjs';

const BASE = 'https://raw.githubusercontent.com/turbodragune-sketch/karten-app/bilddaten/';
const SCAN_W = 220; // wie erkennung.js
const SLEEVE = Number(process.env.SLEEVE ?? 0.7); // Anteil Karten in Hülle
const HASH_SURE = { d: 110, gap: 40 }, HASH_OK = { d: 150, gap: 24 }, HASH_WEAK = { d: 160, gap: 20 }; // wie app.js

let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = (a) => a[Math.floor(rnd() * a.length)];

// Unterlagen: Holztisch, weißer Tisch, dunkle Spielmatte, graue Decke, Hand (Hautton)
const BGS = [
  (x, y) => { const v = 0.5 + 0.5 * Math.sin(x * 0.02 + Math.sin(y * 0.01) * 3); return [120 + 50 * v, 80 + 35 * v, 45 + 20 * v]; },
  (x, y) => [232 - y * 0.03, 230 - y * 0.03, 226 - y * 0.03],
  (x, y) => [28, 30, 40],
  (x, y) => { const v = ((x * 7 + y * 13) % 11) * 3; return [120 + v, 122 + v, 128 + v]; },
  (x, y) => [205, 160, 135],
];

function inv3(m) {
  const [a, b, c, d, e, f, g, h] = m, i = 1;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

async function makeScene(img) {
  // Rahmen 300×419, Rahmen-Ausschnitt der App (+6 %/4 %), Suchbereich (+14 %/10 %) = ganzes Szenenbild
  const gw = 300, gh = 419, rw = gw * (1 + 2 * MARGIN_X), rh = gh * (1 + 2 * MARGIN_Y);
  const ew = Math.round(rw * 1.28), eh = Math.round(rh * 1.2);
  const r = { x: (ew - rw) / 2, y: (eh - rh) / 2, w: rw, h: rh };
  const CW = 315, CH = 440;
  const { data: card } = await sharp(img).removeAlpha().resize(CW, CH, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const hard = rnd() < 0.6;
  const s = hard ? 0.6 + rnd() * 0.4 : 0.9 + rnd() * 0.1;
  const ang = ((rnd() - 0.5) * (hard ? 24 : 4) * Math.PI) / 180, p = (rnd() - 0.5) * (hard ? 0.12 : 0.02);
  const cw = gw * s, ch = cw * 88 / 63, cx = ew / 2 + (rnd() - 0.5) * gw * (hard ? 0.16 : 0.05), cy = eh / 2 + (rnd() - 0.5) * gh * (hard ? 0.12 : 0.04);
  const q = [[-cw / 2 * (1 - p), -ch / 2], [cw / 2 * (1 - p), -ch / 2], [cw / 2 * (1 + p), ch / 2], [-cw / 2 * (1 + p), ch / 2]]
    .map(([x, y]) => [cx + x * Math.cos(ang) - y * Math.sin(ang), cy + x * Math.sin(ang) + y * Math.cos(ang)]);
  const M = inv3(homography(q, CW, CH)); const bg = pick(BGS);
  // Kartenhülle (die meisten Sammler): 3–4 % größer, milchiger Rand, Glanz über der Karte
  const sleeve = rnd() < SLEEVE, su = CW * 0.035, sv = CH * 0.03;
  const gx0 = rnd() * ew, gy0 = rnd() * eh, gk = 0.6 + rnd();
  const gloss = (x, y) => Math.max(0.15, 1 - Math.hypot(x - gx0, (y - gy0) * 0.5) / (ew * 0.5 * gk));
  const out = Buffer.alloc(ew * eh * 3);
  for (let y = 0; y < eh; y++) for (let x = 0; x < ew; x++) {
    const z = M[6] * x + M[7] * y + M[8], u = (M[0] * x + M[1] * y + M[2]) / z, v = (M[3] * x + M[4] * y + M[5]) / z;
    const o = (y * ew + x) * 3; let c;
    if (u >= 0 && v >= 0 && u < CW - 1 && v < CH - 1) {
      const xi = u | 0, yi = v | 0, fx = u - xi, fy = v - yi, i = (yi * CW + xi) * 3, rr = CW * 3;
      c = [0, 1, 2].map((k) => (card[i + k] * (1 - fx) + card[i + 3 + k] * fx) * (1 - fy) + (card[i + rr + k] * (1 - fx) + card[i + rr + 3 + k] * fx) * fy);
      if (sleeve) c = c.map((v) => v * 0.82 + 255 * 0.18 * gloss(x, y)); // glänzende Hülle über der Karte
    } else if (sleeve && u >= -su && v >= -sv && u < CW - 1 + su && v < CH - 1 + sv) {
      c = bg(x, y).map((v) => v * 0.7 + 235 * 0.3); // durchsichtiger, leicht milchiger Hüllenrand
    } else c = bg(x, y);
    const n = (rnd() - 0.5) * 16;
    for (let k = 0; k < 3; k++) out[o + k] = Math.max(0, Math.min(255, c[k] + n));
  }
  let sh = sharp(out, { raw: { width: ew, height: eh, channels: 3 } }).blur(0.6 + rnd() * 1.2).modulate({ brightness: 0.5 + rnd() * 0.75 });
  if (rnd() < 0.3) { // Lichtreflex (Hülle, Lampe)
    const gx = Math.round(rnd() * ew * 0.6), gy = Math.round(rnd() * eh * 0.6), gr = Math.round(40 + rnd() * 60);
    const svg = `<svg width="${ew}" height="${eh}"><defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="0.85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><ellipse cx="${gx + gr}" cy="${gy + gr}" rx="${gr * 1.6}" ry="${gr}" fill="url(#g)"/></svg>`;
    sh = sharp(await sh.toBuffer(), { raw: { width: ew, height: eh, channels: 3 } }).composite([{ input: Buffer.from(svg) }]);
  }
  const jpg = await sh.jpeg({ quality: 55 }).toBuffer();
  return { jpg, ew, eh, r, hard, sleeve };
}

async function oldWay(idx, sc, region) {
  const getGray = async ([x, y, w, h]) => {
    const l = Math.max(0, Math.round(sc.r.x + x)), t = Math.max(0, Math.round(sc.r.y + y));
    return grayOf(await sharp(sc.jpg).extract({ left: l, top: t, width: Math.min(Math.round(w), sc.ew - l), height: Math.min(Math.round(h), sc.eh - t) }).toBuffer());
  };
  return matchCrop(idx, getGray, sc.r.w, sc.r.h, region);
}
async function newWay(idx, sc, region) {
  const sw = SCAN_W, shh = Math.round((SCAN_W * sc.eh) / sc.ew), k = sw / sc.ew;
  const { data } = await sharp(sc.jpg).resize(sw, shh, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const t = performance.now();
  const fr = prepareFrame(data, sw, shh, [sc.r.x * k, sc.r.y * k, sc.r.w * k, sc.r.h * k]);
  const o = scanIndex(fr, idx, region);
  return { top: o.top, ms: performance.now() - t, found: o.found };
}

function judge(idx, top, name) {
  const b = top[0]; if (!b) return { hit: false, acc: false };
  const nm = idx.names[idx.ni[b.i]], other = top.find((x) => idx.names[idx.ni[x.i]] !== nm), gap = other ? other.d - b.d : 64;
  const acc = (b.d <= HASH_SURE.d && gap >= HASH_SURE.gap) || (b.d <= HASH_OK.d && gap >= HASH_OK.gap);
  const weak = b.d <= HASH_WEAK.d && gap >= HASH_WEAK.gap;
  return { hit: nm === name, acc, weak, d: b.d };
}

async function run(game, n) {
  const idx = decodeIndex(await (await fetch(BASE + game + '.json')).json());
  const have = new Set(idx.ids);
  const cards = (await SOURCES[game]()).filter((c) => have.has(c.id));
  const region = idx.region || regionOf(game);
  const st = { weakOk: 0, weakWrong: 0, sl: { n: 0, old: 0, neu: 0 }, old: { hit: 0, acc: 0, wrong: 0 }, neu: { hit: 0, acc: 0, wrong: 0 }, hard: { old: 0, neu: 0, n: 0 }, ms: [], found: 0, n: 0 };
  for (let k = 0; k < n; k++) {
    const c = pick(cards); const b = await bytes(c.img); if (!b) continue;
    const sc = await makeScene(b);
    const o = judge(idx, await oldWay(idx, sc, region), c.name);
    const nw = await newWay(idx, sc, region); const j = judge(idx, nw.top, c.name);
    st.n++; st.ms.push(nw.ms); if (nw.found) st.found++;
    for (const [key, v] of [['old', o], ['neu', j]]) { if (v.hit) st[key].hit++; if (v.acc && v.hit) st[key].acc++; if (v.acc && !v.hit) st[key].wrong++; }
    if (j.weak && !j.acc) { if (j.hit) st.weakOk++; else st.weakWrong++; }
    if (sc.sleeve) { st.sl.n++; if (o.acc && o.hit) st.sl.old++; if (j.acc && j.hit) st.sl.neu++; }
    if (sc.hard) { st.hard.n++; if (o.acc && o.hit) st.hard.old++; if (j.acc && j.hit) st.hard.neu++; }
    console.log(`${game} ${sc.hard ? 'schwer' : 'leicht'}${sc.sleeve ? '+Hülle' : '      '}  alt: ${o.hit ? 'OK' : 'XX'} ${o.acc ? 'sicher' : '      '} d=${o.d}   neu: ${j.hit ? 'OK' : 'XX'} ${j.acc ? 'sicher' : '      '} d=${j.d} ${nw.found ? 'Rand' : '----'} ${nw.ms.toFixed(0)} ms  ${c.name}`);
  }
  st.ms.sort((a, b) => a - b);
  console.log(`ERGEBNIS ${game} (${st.n} Karten, davon ${st.hard.n} schwer): ` +
    `ALT richtig ${st.old.hit}, sicher erkannt ${st.old.acc}, falsch sicher ${st.old.wrong} | ` +
    `NEU richtig ${st.neu.hit}, sicher erkannt ${st.neu.acc}, falsch sicher ${st.neu.wrong} | schwer sicher: alt ${st.hard.old}, neu ${st.hard.neu} | ` +
    `nur schwach: richtig ${st.weakOk}, falsch ${st.weakWrong} | in Hülle (${st.sl.n}) sicher: alt ${st.sl.old}, neu ${st.sl.neu} | Rand gefunden ${st.found}, Rechenzeit Median ${st.ms[st.ms.length >> 1]?.toFixed(0)} ms`);
}

const args = process.argv.slice(2);
const n = Number(args[0]) || 40;
for (const g of args.slice(1).length ? args.slice(1) : ['pokemon', 'mtg', 'yugioh', 'onepiece', 'lorcana']) {
  try { await run(g, n); } catch (e) { console.warn(`${g}: nicht möglich (${e.message})`); }
}
