#!/usr/bin/env node
// bild-index.mjs – baut die Bild-Fingerabdrücke (bildhash.js) aller Karten für den schnellen Scan.
// Läuft als GitHub Action (kostenlos) und legt die Dateien in den Branch "bilddaten".
// Inkrementell: schon berechnete Karten werden aus dem letzten Stand übernommen, pro Lauf höchstens
// MAX_NEW neue Bilder geladen. Nach einigen Läufen ist alles vollständig.
//
// Quellen (alle frei): TCGdex (Pokémon), Scryfall unique_artwork (Magic), YGOPRODeck (Yu-Gi-Oh!),
// TCGplayer-Produktbilder über die Preisdateien (One Piece, Lorcana, Digimon, ...).
//
// Aufruf: node tools/bild-index.mjs [spiele...]   (braucht: npm i sharp)
//         node tools/bild-index.mjs --selftest pokemon   -> prüft die Treffsicherheit mit verfremdeten Bildern

import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { W, H, WORDS, toGray, hashGray, regionOf, encodeHashes, decodeIndex, matchCrop, MARGIN_X, MARGIN_Y } from '../bildhash.js';

const OUT = process.env.BILD_OUT || join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'bilder');
const PREV = process.env.BILD_PREV || 'https://raw.githubusercontent.com/turbodragune-sketch/karten-app/bilddaten/';
const PRICES = 'https://raw.githubusercontent.com/turbodragune-sketch/karten-app/preisdaten/';
const MAX_NEW = Number(process.env.MAX_NEW || 300000);
// gleichzeitige Downloads je Quelle (YGOPRODeck erlaubt max. 20 Anfragen/s)
const CONC = { yugioh: 6 };
const UA = 'KartenApp-BildIndex/0.1';
const DATA_GAMES = ['onepiece', 'lorcana', 'digimon', 'fab', 'swu', 'dbsfw', 'weiss', 'riftbound', 'gundam', 'unionarena', 'vanguard'];
const ALL = ['pokemon', 'pkenergie', 'mtg', 'yugioh', ...DATA_GAMES];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function json(url) { for (let i = 0; i < 3; i++) { try { return await json1(url); } catch (e) { if (i === 2 || !/^(429|5\d\d) /.test(e.message)) throw e; await sleep(5000 * (i + 1)); } } }
async function json1(url) { const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }
export async function bytes(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { headers: { 'User-Agent': UA } }); if (r.status === 404) return null; if (!r.ok) throw new Error(r.status); return Buffer.from(await r.arrayBuffer()); }
    catch { await sleep(500 * (i + 1)); }
  }
  return null;
}
export async function grayOf(buf) {
  const { data } = await sharp(buf).removeAlpha().resize(W, H, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  return toGray(data, 3);
}

// mittlere Farbe der Kartenmitte (wie bildscan.js CENTER), für Energien
export async function centerColor(buf) {
  const { data } = await sharp(buf).removeAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = Math.round(H * 0.3); y < Math.round(H * 0.6); y++) for (let x = Math.round(W * 0.3); x < Math.round(W * 0.7); x++) { const o = (y * W + x) * 3; r += data[o]; g += data[o + 1]; b += data[o + 2]; n++; }
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

// ---------- Kartenlisten: [{ id, name, img }] ----------
export const SOURCES = {
  async pokemon() {
    const list = await json('https://api.tcgdex.net/v2/en/cards');
    return list.filter((c) => c.image).map((c) => ({ id: c.id, name: c.name, img: c.image + '/low.jpg' }));
  },
  // Basis-Energien: TCGdex hat für neue Energie-Sets (sve, mee) keine Bilder -> Bild von images.pokemontcg.io (frei)
  async pkenergie() {
    const list = await json('https://api.tcgdex.net/v2/en/cards');
    const basic = /^(Basic )?(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy$/;
    return list.filter((c) => basic.test(c.name) && !/^tk-/.test(c.id)).map((c) => {
      const i = c.id.lastIndexOf('-'), set = c.id.slice(0, i), num = String(Number(c.localId ?? c.id.slice(i + 1)));
      return { id: c.id, name: c.name.replace(/^Basic /, ''), img: c.image ? c.image + '/low.jpg' : `https://images.pokemontcg.io/${set}/${num}.png` };
    });
  },
  async mtg() {
    // Liste aller Bulk-Dateien holen und die mit einem Bild je Artwork nehmen
    const list = await json('https://api.scryfall.com/bulk-data');
    const types = (list.data || []).map((x) => x.type);
    console.log('Scryfall-Bulk-Typen:', types.join(', '));
    const bulk = (list.data || []).find((x) => x.type === 'unique_artwork') || (list.data || []).find((x) => x.type === 'oracle_cards');
    if (!bulk) throw new Error('Scryfall: keine passende Bulk-Datei (' + types.join(', ') + ')');
    // Feldname der Download-Adresse kann sich ändern: alle bekannten probieren, sonst Detailseite laden
    const findUrl = (o) => o.download_uri || o.download_url || o.jsonl_download_uri || Object.values(o).find((v) => typeof v === 'string' && /^https:\/\/.*\.jsonl?(\.gz)?(\?.*)?$/.test(v) && !/api\.scryfall\.com\/bulk-data/.test(v));
    let url = findUrl(bulk);
    if (!url && bulk.uri) url = findUrl(await json(bulk.uri));
    if (!url) throw new Error('Scryfall: keine Download-Adresse. Felder: ' + Object.keys(bulk).join(', '));
    console.log('Scryfall-Download:', url);
    // .json oder .jsonl (eine Karte pro Zeile), evtl. gzip-komprimiert
    let buf = await bytes(url); if (!buf) throw new Error('Scryfall-Download fehlgeschlagen');
    if (buf[0] === 0x1f && buf[1] === 0x8b) { const { gunzipSync } = await import('node:zlib'); buf = gunzipSync(buf); }
    const txt = buf.toString('utf8').trim();
    const all = txt.startsWith('[') ? JSON.parse(txt) : txt.split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return all.filter((c) => !c.digital && (c.image_uris?.small || c.card_faces?.[0]?.image_uris?.small))
      .map((c) => ({ id: `${c.set}/${c.collector_number}`, name: c.name, img: c.image_uris?.small || c.card_faces[0].image_uris.small }));
  },
  async yugioh() {
    const r = await json('https://db.ygoprodeck.com/api/v7/cardinfo.php');
    const out = [];
    for (const c of r.data || []) for (const im of c.card_images || []) out.push({ id: `${c.id}:${im.id}`, name: c.name, img: im.image_url_small });
    return out;
  },
};
for (const g of DATA_GAMES) SOURCES[g] = async () => {
  const d = await json(PRICES + g + '.json');
  const seen = new Set(); const out = [];
  for (const r of d.tp || []) { if (!r[4] || seen.has(r[4])) continue; seen.add(r[4]); out.push({ id: String(r[4]), name: String(r[0]).replace(/\s*\([^)]*\)/g, '').trim(), img: `https://tcgplayer-cdn.tcgplayer.com/product/${r[4]}_200w.jpg` }); }
  return out;
};

async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } })); }

async function buildGame(game, budget) {
  const region = regionOf(game);
  const cards = await SOURCES[game]();
  let prev = null; try { prev = decodeIndex(await json(PREV + game + '.json')); } catch {}
  const old = new Map();
  const withCol = game === 'pkenergie'; // Energien unterscheiden sich fast nur in der Farbe: mittlere Farbe der Kartenmitte mitspeichern
  if (prev && !withCol && JSON.stringify(prev.region) === JSON.stringify(region)) prev.ids.forEach((id, i) => old.set(id, prev.hashes.slice(i * WORDS, (i + 1) * WORDS)));
  const todo = cards.filter((c) => !old.has(c.id)).slice(0, budget);
  const fresh = new Map(), cols = new Map(); let fail = 0;
  const conc = CONC[game] || 24;
  await pool(todo, conc, async (c) => {
    if (conc < 10) await sleep(300);
    const b = await bytes(c.img); if (!b) { fail++; return; }
    try { fresh.set(c.id, hashGray(await grayOf(b), region)); if (withCol) cols.set(c.id, await centerColor(b)); } catch { fail++; }
  });
  const ids = [], names = [], ni = [], hs = [], cs = []; const nameIdx = new Map();
  for (const c of cards) {
    const h = old.get(c.id) || fresh.get(c.id); if (!h) continue;
    if (!nameIdx.has(c.name)) { nameIdx.set(c.name, names.length); names.push(c.name); }
    ids.push(c.id); ni.push(nameIdx.get(c.name)); hs.push(h); if (withCol) cs.push(cols.get(c.id) || [128, 128, 128]);
  }
  const data = { v: 1, game, region, updatedAt: new Date().toISOString(), ids, names, ni, h: Buffer.from(encodeHashes(hs)).toString('base64'), ...(withCol ? { c: cs } : {}) };
  await writeFile(join(OUT, game + '.json'), JSON.stringify(data));
  console.log(`${game}: ${ids.length}/${cards.length} Karten (neu ${fresh.size}, Fehler ${fail})`);
  return { count: ids.length, total: cards.length, used: todo.length };
}

// ---------- Selbsttest: verfremdete Kamerabilder simulieren und suchen ----------
// wie in der App: Rahmen-Ausschnitt mit Rand, Karte leicht verschoben/verkleinert, Unschärfe, Licht, JPEG
async function selftest(game, n = 40) {
  const idx = decodeIndex(await json(PREV + game + '.json').catch(async () => JSON.parse(await (await import('node:fs/promises')).readFile(join(OUT, game + '.json'), 'utf8'))));
  const cards = (await SOURCES[game]()).filter((c) => idx.ids.includes(c.id));
  const pick = Array.from({ length: n }, () => cards[Math.floor(Math.random() * cards.length)]);
  const region = regionOf(game); let ok = 0; const d1s = [], gaps = [];
  for (const c of pick) {
    const b = await bytes(c.img); if (!b) continue;
    // Kamera-Ausschnitt nachbauen: Rahmen + Rand, Karte füllt 85–100 % des Rahmens, verschoben, leicht gedreht,
    // unscharf, andere Helligkeit, starke JPEG-Kompression
    const gw = 300, gh = 419, bw = Math.round(gw * (1 + 2 * MARGIN_X)), bh = Math.round(gh * (1 + 2 * MARGIN_Y));
    const f = 0.85 + Math.random() * 0.15, cw = Math.round(gw * f), chh = Math.round(gh * f);
    const card = await sharp(b).resize(cw, chh, { fit: 'fill' }).rotate(3 * (Math.random() - 0.5), { background: '#4a4a55' }).blur(1.5).modulate({ brightness: 0.75 + Math.random() * 0.5 }).toBuffer();
    const meta = await sharp(card).metadata();
    const left = Math.round((bw - meta.width) / 2 + (Math.random() - 0.5) * 0.06 * bw), tp = Math.round((bh - meta.height) / 2 + (Math.random() - 0.5) * 0.05 * bh);
    const shot = await sharp({ create: { width: bw, height: bh, channels: 3, background: '#4a4a55' } }).composite([{ input: card, left: Math.min(Math.max(0, left), bw - meta.width), top: Math.min(Math.max(0, tp), bh - meta.height) }]).jpeg({ quality: 55 }).toBuffer();
    const getGray = async ([x, y, w, h]) => { const l = Math.max(0, Math.round(x)), t = Math.max(0, Math.round(y)); return grayOf(await sharp(shot).extract({ left: l, top: t, width: Math.min(Math.round(w), bw - l), height: Math.min(Math.round(h), bh - t) }).toBuffer()); };
    const top = await matchCrop(idx, getGray, bw, bh, region);
    const best = top[0]; const other = top.find((x) => idx.names[idx.ni[x.i]] !== idx.names[idx.ni[best.i]]);
    const hit = idx.names[idx.ni[best.i]] === c.name; if (hit) ok++;
    d1s.push(best.d); gaps.push(other ? other.d - best.d : 99);
    console.log(`${hit ? 'OK ' : 'XX '} ${c.name} -> ${idx.names[idx.ni[best.i]]}  d=${best.d} Abstand zum Nächsten=${other ? other.d - best.d : '-'}`);
  }
  const med = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(`SELBSTTEST ${game}: ${ok}/${pick.length} richtig, Median d=${med(d1s)}, Median Abstand=${med(gaps)}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--selftest') {
    for (const g of args.slice(1).length ? args.slice(1) : ['pokemon']) { try { await selftest(g); } catch (e) { console.warn(`SELBSTTEST ${g}: nicht möglich (${e.message})`); } }
    return;
  }
  const games = args.length ? args : ALL;
  await mkdir(OUT, { recursive: true });
  let budget = MAX_NEW; const index = { updatedAt: new Date().toISOString(), games: {} };
  // Spiele, die in diesem Lauf nicht dran sind, unverändert übernehmen (der Branch wird komplett ersetzt)
  try {
    const prevIdx = await json(PREV + 'index.json');
    for (const [g, info] of Object.entries(prevIdx.games || {})) {
      if (games.includes(g)) continue;
      try { const p = await json(PREV + g + '.json'); await writeFile(join(OUT, g + '.json'), JSON.stringify(p)); index.games[g] = info; } catch {}
    }
  } catch {}
  for (const g of games) {
    try { const r = await buildGame(g, Math.max(0, budget)); budget -= r.used; index.games[g] = { count: r.count, total: r.total, region: regionOf(g) }; }
    catch (e) {
      console.warn(`${g}: übersprungen (${e.message})`);
      try { const p = await json(PREV + g + '.json'); await writeFile(join(OUT, g + '.json'), JSON.stringify(p)); index.games[g] = { count: p.ids.length, total: null, region: p.region }; } catch {}
    }
  }
  await writeFile(join(OUT, 'index.json'), JSON.stringify(index, null, 1));
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
