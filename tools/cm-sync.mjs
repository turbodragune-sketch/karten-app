#!/usr/bin/env node
// cm-sync.mjs – Preisdaten für die zweite App „Cardmarket-Scanner“ (Ordner cm/).
// Nur Cardmarket, nur Pokémon, Magic, Disney Lorcana und One Piece.
//
// Quelle: öffentliche, täglich aktualisierte Cardmarket-Dateien (kostenlos, ohne Konto)
//   https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_<idGame>.json
//   https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_<idGame>.json
// Pokémon braucht keine Datei: TCGdex liefert die Cardmarket-Werte live mit der Karte.
// Lorcana: Cardmarket nennt keine Erweiterungsnamen, daher Zuordnung über Lorcast (Namensabgleich).
//
// Ausgabe (Ordner CM_OUT, Standard data/cm):
//   mtg/<idProduct % 100>.json   { idProduct: P }                      (Magic-Karte über Scryfall cardmarket_id)
//   lorcana.json, onepiece.json  { v, game, updatedAt, exp: {idExpansion: [name, code]}, rows: [[name, idProduct, idExpansion, ...P]] }
//   index.json
// P = [ab, ø, trend, ø1, ø7, ø30, abFoil, øFoil, trendFoil, ø1Foil, ø7Foil, ø30Foil]   (0 = kein Wert)
// Aufruf: node tools/cm-sync.mjs [mtg] [lorcana] [onepiece]     Node 18+

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const UA = 'KartenApp-CmSync/0.1';
const OUT = process.env.CM_OUT || join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'cm');
const CM = 'https://downloads.s3.cardmarket.com/productCatalog';
export const SHARDS = 100;
export const P_KEYS = ['low', 'avg', 'trend', 'avg1', 'avg7', 'avg30', 'low-foil', 'avg-foil', 'trend-foil', 'avg1-foil', 'avg7-foil', 'avg30-foil'];
export const GAMES = { mtg: 1, onepiece: 18, lorcana: 19 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJson(url, { optional = false } = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (res.ok) return res.json();
    if (optional && (res.status === 403 || res.status === 404)) return null;
    if (attempt === 3) throw new Error(`HTTP ${res.status} bei ${url}`);
    await sleep(2000 * attempt);
  }
}
export const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const r2 = (v) => (typeof v === 'number' && v > 0 ? Math.round(v * 100) / 100 : 0);
export const pOf = (g) => P_KEYS.map((k) => r2(g[k]));

async function guide(idGame) {
  const g = await getJson(`${CM}/priceGuide/price_guide_${idGame}.json`);
  const list = g.priceGuides || [];
  if (list[0]) console.log(`Preisguide ${idGame}: ${list.length} Einträge, Felder: ${Object.keys(list[0]).join(', ')}`);
  return new Map(list.map((p) => [p.idProduct, pOf(p)]));
}
async function singles(idGame) {
  const p = await getJson(`${CM}/productList/products_singles_${idGame}.json`);
  const list = p.products || [];
  if (list[0]) console.log(`Produktliste ${idGame}: ${list.length} Einzelkarten, Felder: ${Object.keys(list[0]).join(', ')}`);
  return list;
}

// Magic: nur Preise, verteilt auf kleine Dateien (die App lädt nur die eine, die sie braucht)
export function shardPrices(prices) {
  const shards = Array.from({ length: SHARDS }, () => ({}));
  for (const [id, p] of prices) if (p.some(Boolean)) shards[id % SHARDS][id] = p;
  return shards;
}

// One Piece: Erweiterung = häufigstes Code-Präfix im Namen, z.B. "Roronoa Zoro (OP01-001)" -> OP01
export function onePieceExpansions(products) {
  const count = {};
  for (const p of products) {
    const m = /\(((?:OP|ST|EB|PRB|P)\d*)-\d{3}\)/.exec(p.name);
    if (!m) continue;
    const c = (count[p.idExpansion] ||= {}); c[m[1]] = (c[m[1]] || 0) + 1;
  }
  const exp = {};
  for (const [id, c] of Object.entries(count)) { const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0][0]; exp[id] = [best, best]; }
  return exp;
}

// Lorcana: Erweiterung über Namensabgleich mit den Lorcast-Sets
export async function lorcanaExpansions(products, fetchJson = getJson) {
  const sets = (await fetchJson('https://api.lorcast.com/v0/sets').catch(() => null))?.results || [];
  const setNames = [];
  for (const s of sets) {
    await sleep(150);
    const cards = (await fetchJson(`https://api.lorcast.com/v0/sets/${encodeURIComponent(s.id)}/cards`).catch(() => null)) || [];
    setNames.push({ name: s.name, code: s.code, names: new Set((Array.isArray(cards) ? cards : cards.results || []).map((c) => norm(c.name + (c.version ? ' ' + c.version : '')))) });
  }
  const byExp = {};
  for (const p of products) (byExp[p.idExpansion] ||= []).push(norm(p.name));
  const exp = {};
  for (const [id, names] of Object.entries(byExp)) {
    let best = null, bestN = 0;
    for (const s of setNames) { const n = names.filter((x) => s.names.has(x)).length; if (n > bestN) { best = s; bestN = n; } }
    if (best && bestN >= Math.max(2, names.length * 0.3)) exp[id] = [best.name, String(best.code)];
  }
  return exp;
}

export function gameRows(products, prices) {
  const rows = [];
  for (const p of products) {
    const pr = prices.get(p.idProduct) || P_KEYS.map(() => 0);
    rows.push([p.name, p.idProduct, p.idExpansion || 0, ...pr]);
  }
  return rows;
}

async function main() {
  const keys = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(GAMES);
  await mkdir(OUT, { recursive: true });
  const index = { updatedAt: new Date().toISOString(), games: {} };
  for (const key of keys) {
    const id = GAMES[key]; if (!id) { console.warn('Unbekannt:', key); continue; }
    const t = Date.now();
    const prices = await guide(id);
    if (key === 'mtg') {
      const shards = shardPrices(prices);
      await mkdir(join(OUT, 'mtg'), { recursive: true });
      await Promise.all(shards.map((s, i) => writeFile(join(OUT, 'mtg', `${i}.json`), JSON.stringify(s))));
      index.games.mtg = { shards: SHARDS, count: prices.size };
    } else {
      const products = await singles(id);
      const exp = key === 'onepiece' ? onePieceExpansions(products) : await lorcanaExpansions(products);
      const rows = gameRows(products, prices);
      await writeFile(join(OUT, `${key}.json`), JSON.stringify({ v: 1, game: key, updatedAt: index.updatedAt, exp, rows }));
      index.games[key] = { file: `${key}.json`, count: rows.length, expansions: Object.keys(exp).length };
    }
    console.log(`${key}: fertig (${((Date.now() - t) / 1000).toFixed(0)} s)`, JSON.stringify(index.games[key]));
  }
  await writeFile(join(OUT, 'index.json'), JSON.stringify(index, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e); process.exit(1); });
