#!/usr/bin/env node
// karten-db.mjs – gemeinsame Kartendatenbank für beide Apps (Karten-Scanner und Cardmarket-Scanner).
// Läuft täglich als GitHub Action und legt die Dateien in den Branch "kartendaten".
// Alle Quellen sind kostenlos und werden nur hier (serverseitig, 1x am Tag) abgefragt, nicht von jedem Handy.
//
// Aufbau (gleich für alle Spiele, Schlüssel = dieselbe Karten-ID wie im Bild-Index "bilddaten"):
//   <spiel>/index.json        { v, game, label, updatedAt, sets: { <set>: [name, jahr, anzahl] }, names: [[name, id], …] }
//   <spiel>/<set>.json        { v, game, set: {code, name, year, total}, cards: { <id>: Karte } }
//   index.json                Übersicht aller Spiele
// Karte = { n: Name (englisch), nd?: Name deutsch, num: Nummer, r?: Seltenheit, a?: Illustrator, img?: Bild-URL,
//           cm?: Cardmarket-Produkt-ID, v?: Variante }
// Spiele: pokemon (TCGdex), mtg (Scryfall unique_artwork), lorcana + onepiece (tägliche Preisdatei / TCGCSV-Liste).
//
// Aufruf: node tools/karten-db.mjs [spiele...]     Node 18+

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = process.env.KDB_OUT || join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'kartendaten');
const PRICES = 'https://raw.githubusercontent.com/turbodragune-sketch/karten-app/preisdaten/';
const UA = 'KartenApp-KartenDB/0.1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function json(url) {
  for (let i = 0; i < 3; i++) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } }).catch(() => null);
    if (r?.ok) return r.json();
    if (r && r.status === 404) return null;
    await sleep(3000 * (i + 1));
  }
  throw new Error('Abruf fehlgeschlagen: ' + url);
}
async function bytes(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error(r.status + ' ' + url);
  return Buffer.from(await r.arrayBuffer());
}
const yearOf = (d) => (d ? Number(String(d).slice(0, 4)) || null : null);
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && v !== ''));
export const safeSet = (s) => String(s || 'x').toLowerCase().replace(/[^a-z0-9._-]+/g, '_').slice(0, 60) || 'x';

// ---------- Quellen: liefern { label, sets: Map(code -> {code,name,year,total}), cards: [{id, set, ...Karte}] }

const SOURCES = {
  async pokemon() {
    const sets = new Map(); const cards = [];
    const list = (await json('https://api.tcgdex.net/v2/en/sets')) || [];
    for (const s of list) {
      await sleep(80);
      const en = await json(`https://api.tcgdex.net/v2/en/sets/${encodeURIComponent(s.id)}`).catch(() => null);
      if (!en?.cards?.length) continue;
      await sleep(80);
      const de = await json(`https://api.tcgdex.net/v2/de/sets/${encodeURIComponent(s.id)}`).catch(() => null);
      const deName = new Map((de?.cards || []).map((c) => [c.id, c.name]));
      sets.set(s.id, { code: s.id, name: en.name, year: yearOf(en.releaseDate), total: en.cardCount?.official ?? en.cards.length });
      for (const c of en.cards) {
        const nd = deName.get(c.id);
        cards.push(clean({ id: c.id, set: s.id, n: c.name, nd: nd && nd !== c.name ? nd : null, num: c.localId + (en.cardCount?.official ? '/' + en.cardCount.official : ''), img: c.image ? c.image + '/high.webp' : null }));
      }
    }
    return { label: 'Pokémon', sets, cards };
  },
  async mtg() {
    const list = await json('https://api.scryfall.com/bulk-data');
    const bulk = (list.data || []).find((x) => x.type === 'unique_artwork');
    if (!bulk) throw new Error('Scryfall: keine unique_artwork-Datei');
    const findUrl = (o) => o.download_uri || o.download_url || o.jsonl_download_uri || Object.values(o).find((v) => typeof v === 'string' && /^https:\/\/.*\.jsonl?(\.gz)?(\?.*)?$/.test(v) && !/api\.scryfall\.com\/bulk-data/.test(v));
    let url = findUrl(bulk); if (!url && bulk.uri) url = findUrl(await json(bulk.uri));
    if (!url) throw new Error('Scryfall: keine Download-Adresse');
    let buf = await bytes(url);
    if (buf[0] === 0x1f && buf[1] === 0x8b) { const { gunzipSync } = await import('node:zlib'); buf = gunzipSync(buf); }
    const txt = buf.toString('utf8').trim();
    const all = txt.startsWith('[') ? JSON.parse(txt) : txt.split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const sets = new Map(); const cards = [];
    for (const c of all) {
      if (c.digital) continue;
      if (!sets.has(c.set)) sets.set(c.set, { code: c.set, name: c.set_name, year: yearOf(c.released_at), total: 0 });
      sets.get(c.set).total++;
      const img = c.image_uris?.normal || c.card_faces?.[0]?.image_uris?.normal || null;
      cards.push(clean({ id: `${c.set}/${c.collector_number}`, set: c.set, n: c.name, num: c.collector_number, r: c.rarity, a: c.artist, img, cm: c.cardmarket_id || null }));
    }
    return { label: 'Magic: The Gathering', sets, cards };
  },
};
// Lorcana, One Piece: Kartenliste aus der täglichen Preisdatei (TCGCSV-Teil: Name, Set, Nummer, Produkt-ID = Bild-Index-ID)
for (const [g, label] of [['lorcana', 'Disney Lorcana'], ['onepiece', 'One Piece Card Game']]) SOURCES[g] = async () => {
  const d = await json(PRICES + g + '.json');
  const sets = new Map(); const cards = []; const seen = new Set();
  for (const r of d?.tp || []) {
    const [name, setName, setCode, number, pid] = r; if (!pid || seen.has(pid)) continue; seen.add(pid);
    const code = setCode || setName || 'x';
    if (!sets.has(code)) sets.set(code, { code, name: setName, year: null, total: 0 });
    sets.get(code).total++;
    const v = (String(name).match(/\(([^)]+)\)/g) || []).map((x) => x.slice(1, -1)).filter((x) => !/^[\d\s-]+$/.test(x)).join(', ');
    cards.push(clean({ id: String(pid), set: code, n: String(name).replace(/\s*\([^)]*\)/g, '').trim(), num: number, v: v || null, img: `https://tcgplayer-cdn.tcgplayer.com/product/${pid}_in_1000x1000.jpg` }));
  }
  return { label, sets, cards };
};
export { SOURCES };

// ---------- Dateien schreiben

export function buildFiles(game, src) {
  const files = {}; const bySet = new Map();
  for (const c of src.cards) { const k = c.set; if (!bySet.has(k)) bySet.set(k, {}); const { id, set, ...rest } = c; bySet.get(k)[id] = rest; }
  const sets = {};
  for (const [code, cards] of bySet) {
    const s = src.sets.get(code) || { code, name: code };
    files[`${game}/${safeSet(code)}.json`] = { v: 1, game, set: s, cards };
    sets[code] = [s.name || code, s.year || null, Object.keys(cards).length, safeSet(code)];
  }
  // Namensliste für die Suche ohne Netz: englischer und (falls anders) deutscher Name
  const names = src.cards.flatMap((c) => (c.nd && c.nd !== c.n ? [[c.n, c.id], [c.nd, c.id]] : [[c.n, c.id]]));
  files[`${game}/index.json`] = { v: 1, game, label: src.label, updatedAt: new Date().toISOString(), sets, names };
  return files;
}

async function main() {
  const games = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SOURCES);
  const index = { v: 1, updatedAt: new Date().toISOString(), games: {} };
  for (const g of games) {
    const t = Date.now();
    try {
      const src = await SOURCES[g]();
      const files = buildFiles(g, src);
      await mkdir(join(OUT, g), { recursive: true });
      await Promise.all(Object.entries(files).map(([p, d]) => writeFile(join(OUT, p), JSON.stringify(d))));
      index.games[g] = { label: src.label, cards: src.cards.length, sets: src.sets.size };
      console.log(`${g}: ${src.cards.length} Karten in ${src.sets.size} Sets (${((Date.now() - t) / 1000).toFixed(0)} s)`);
    } catch (e) { console.warn(`${g}: übersprungen (${e.message})`); }
  }
  await writeFile(join(OUT, 'index.json'), JSON.stringify(index, null, 1));
  if (!Object.keys(index.games).length) process.exit(1);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e); process.exit(1); });
