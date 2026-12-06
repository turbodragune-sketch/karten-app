#!/usr/bin/env node
// preise-sync.mjs – baut einmal täglich kleine Preisdateien für Kartenarten,
// die keine eigene Live-Preis-API mit Browser-Zugriff haben (Lorcana, One Piece, Riftbound, …).
//
// Quellen (beide kostenlos, beide nur serverseitig nutzbar, kein Browser-CORS):
//  - Cardmarket: öffentliche Preis-Dateien, täglich aktualisiert
//      https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_<idGame>.json
//      https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_<idGame>.json
//  - TCGCSV (TCGplayer-Daten, täglich ~20:00 UTC): https://tcgcsv.com  (Regeln: 1x am Tag, eigener
//    User-Agent, ~100 ms Pause, nicht direkt aus der App abfragen -> genau das macht dieses Skript)
//
// Aufruf:   node tools/preise-sync.mjs            -> schreibt data/preise/<spiel>.json + index.json
//           node tools/preise-sync.mjs --probe    -> listet, welche Cardmarket-Spiel-IDs es gibt
//           node tools/preise-sync.mjs lorcana onepiece   -> nur diese Spiele
// Gedacht für eine tägliche GitHub Action (siehe preis/README.md). Node 18+.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const UA = "KartenApp-PreisSync/0.1";
const OUT = process.env.PREISE_OUT || join(dirname(fileURLToPath(import.meta.url)), "..", "data", "preise");
const CM = "https://downloads.s3.cardmarket.com/productCatalog";
const TCGCSV = "https://tcgcsv.com/tcgplayer";

// Schlüssel = card.game aus der Erkennung. cm = Cardmarket idGame, tcg = TCGplayer-Kategorie.
// Cardmarket-IDs per --probe ermittelt (Dezember 2026). 1 Magic, 3 Yu-Gi-Oh, 6 Pokémon haben Live-APIs.
export const GAMES = {
  lorcana:     { label: "Disney Lorcana",                 cm: 19, tcg: 71 },
  onepiece:    { label: "One Piece Card Game",            cm: 18, tcg: 68 },
  riftbound:   { label: "Riftbound",                      cm: 22, tcg: 89 },
  fab:         { label: "Flesh and Blood",                cm: 16, tcg: 62 },
  digimon:     { label: "Digimon Card Game",              cm: 17, tcg: 63 },
  swu:         { label: "Star Wars Unlimited",            cm: 21, tcg: 79 },
  dbsfw:       { label: "Dragon Ball Super Fusion World", cm: null, tcg: 80 },
  dbs:         { label: "Dragon Ball Super CCG",          cm: 13, tcg: 27 },
  vanguard:    { label: "Cardfight!! Vanguard",           cm: 8,  tcg: 16 },
  weiss:       { label: "Weiß Schwarz",                   cm: 10, tcg: 20 },
  fow:         { label: "Force of Will",                  cm: 7,  tcg: 17 },
  gundam:      { label: "Gundam Card Game",               cm: 24, tcg: 86 },
  unionarena:  { label: "Union Arena",                    cm: null, tcg: 81 },
  sorcery:     { label: "Sorcery: Contested Realm",       cm: 25, tcg: 77 },
  grandarchive:{ label: "Grand Archive",                  cm: null, tcg: 74 },
  shadowverse: { label: "Shadowverse Evolve",             cm: null, tcg: 73 },
  metazoo:     { label: "MetaZoo",                        cm: null, tcg: 66 },
  pokemonjp:   { label: "Pokémon (Japan)",                cm: null, tcg: 85 },
  fftcg:       { label: "Final Fantasy TCG",              cm: 9,  tcg: 24 },
  cyberpunk:   { label: "Cyberpunk TCG",                  cm: 23, tcg: 92 },
  battlespirits:{ label: "Battle Spirits Saga",           cm: 20, tcg: 72 },
  swdestiny:   { label: "Star Wars Destiny",              cm: 15, tcg: 26 },
  wow:         { label: "World of Warcraft TCG",          cm: 2,  tcg: 13 },
  mlp:         { label: "My Little Pony CCG",             cm: 12, tcg: 38 },
  dragoborne:  { label: "Dragoborne",                     cm: 11, tcg: 28 },
  spoils:      { label: "The Spoils",                     cm: 5,  tcg: null },
  hololive:    { label: "hololive OFFICIAL CARD GAME",    cm: null, tcg: 87 },
  naruto:      { label: "Naruto Card Game",               cm: null, tcg: 93 },
  godzilla:    { label: "Godzilla Card Game",             cm: null, tcg: 88 },
  cookierun:   { label: "CookieRun Braverse",             cm: null, tcg: 90 },
  palworld:    { label: "Palworld Card Game",             cm: null, tcg: 91 },
  elestrals:   { label: "Elestrals",                      cm: null, tcg: 83 },
  alphaclash:  { label: "Alpha Clash",                    cm: null, tcg: 78 },
  wixoss:      { label: "WIXOSS",                         cm: null, tcg: 67 },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url, { optional = false } = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
    if (res.ok) return res.json();
    if (optional && (res.status === 403 || res.status === 404)) return null;
    if (attempt === 3) throw new Error(`HTTP ${res.status} bei ${url}`);
    await sleep(2000 * attempt);
  }
}

export const norm = (s) =>
  String(s || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[’'`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const r2 = (v) => (typeof v === "number" && v > 0 ? Math.round(v * 100) / 100 : 0);

// ---------- Cardmarket

async function cardmarket(idGame) {
  const [products, guide] = await Promise.all([
    getJson(`${CM}/productList/products_singles_${idGame}.json`, { optional: true }),
    getJson(`${CM}/priceGuide/price_guide_${idGame}.json`, { optional: true }),
  ]);
  if (!products || !guide) return [];
  const prices = new Map((guide.priceGuides || []).map((p) => [p.idProduct, p]));
  const out = [];
  for (const p of products.products || []) {
    const g = prices.get(p.idProduct);
    if (!g) continue;
    const pr = [r2(g.low), r2(g.avg), r2(g.trend), r2(g.avg7), r2(g["low-foil"]), r2(g["avg-foil"]), r2(g["trend-foil"])];
    if (!pr.some(Boolean)) continue;
    out.push([p.name, p.idProduct, ...pr]); // Format siehe CM_FIELDS
  }
  return out;
}

// ---------- TCGCSV / TCGplayer

async function tcgplayer(cat) {
  const groups = (await getJson(`${TCGCSV}/${cat}/groups`))?.results || [];
  const out = [];
  for (const grp of groups) {
    await sleep(120);
    const products = (await getJson(`${TCGCSV}/${cat}/${grp.groupId}/products`))?.results || [];
    await sleep(120);
    const prices = (await getJson(`${TCGCSV}/${cat}/${grp.groupId}/prices`))?.results || [];
    const byId = new Map();
    for (const pr of prices) {
      if (!byId.has(pr.productId)) byId.set(pr.productId, []);
      byId.get(pr.productId).push(pr);
    }
    for (const p of products) {
      const ext = Object.fromEntries((p.extendedData || []).map((e) => [e.name, e.value]));
      if (!ext.Number && !ext.Rarity) continue; // kein Einzelkarten-Produkt (Display, Booster …)
      const variants = (byId.get(p.productId) || [])
        .map((pr) => [pr.subTypeName, r2(pr.lowPrice), r2(pr.midPrice), r2(pr.highPrice), r2(pr.marketPrice)])
        .filter((v) => v[1] || v[2] || v[4]);
      if (!variants.length) continue;
      out.push([p.name, grp.name, grp.abbreviation || "", ext.Number || "", p.productId, variants]); // Format siehe TP_FIELDS
    }
  }
  return out;
}

// ---------- Zusammenbauen

export async function buildGame(key, cfg) {
  const [cmCards, tpCards] = await Promise.all([
    cfg.cm ? cardmarket(cfg.cm).catch((e) => (console.warn(`[${key}] Cardmarket:`, e.message), [])) : [],
    cfg.tcg ? tcgplayer(cfg.tcg).catch((e) => (console.warn(`[${key}] TCGCSV:`, e.message), [])) : [],
  ]);
  // Kompaktes Format (Dateien werden sonst sehr groß):
  //  tp[i] = [name, setName, setCode, nummer, tcgplayerProductId, [[variante, tief, mitte, hoch, markt], …]]
  //  cm[i] = [name, cardmarketProductId, tief, ø, trend, ø7, tiefFoil, øFoil, trendFoil]   (0 = kein Wert)
  //  tpIdx / cmIdx: normalisierter Name -> Indizes
  const tpIdx = {}, cmIdx = {};
  const add = (idx, n, i) => { if (n) (idx[n] ||= []).includes(i) || idx[n].push(i); };
  tpCards.forEach((c, i) => {
    add(tpIdx, norm(c[0]), i);
    // TCGplayer hängt teils " (Enchanted)" o.ä. an -> Basisname zusätzlich
    add(tpIdx, norm(c[0].replace(/\s*[\(\[].*?[\)\]]\s*/g, " ")), i);
  });
  cmCards.forEach((c, i) => {
    add(cmIdx, norm(c[0]), i);
    add(cmIdx, norm(c[0].replace(/\s*[\(\[].*?[\)\]]\s*/g, " ")), i); // "Zoro (OP01-001)" -> "zoro"
  });
  return { v: 2, game: key, label: cfg.label, updatedAt: new Date().toISOString(), counts: { cardmarket: cmCards.length, tcgplayer: tpCards.length }, tp: tpCards, cm: cmCards, tpIdx, cmIdx };
}

async function probe() {
  for (let id = 1; id <= 40; id++) {
    const p = await getJson(`${CM}/productList/products_singles_${id}.json`, { optional: true }).catch(() => null);
    if (p?.products?.length) {
      const ex = p.products.slice(0, 3).map((x) => `${x.name} [${x.categoryName}]`).join("; ");
      console.log(`Cardmarket idGame ${id}: ${p.products.length} Einzelkarten, z.B. ${ex}`);
    }
    await sleep(150);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--probe")) return probe();
  const keys = args.length ? args : Object.keys(GAMES);
  await mkdir(OUT, { recursive: true });
  const index = { updatedAt: new Date().toISOString(), games: {} };
  for (const key of keys) {
    const cfg = GAMES[key];
    if (!cfg) { console.warn(`Unbekanntes Spiel: ${key}`); continue; }
    const t = Date.now();
    const data = await buildGame(key, cfg);
    const file = `${key}.json`;
    await writeFile(join(OUT, file), JSON.stringify(data));
    index.games[key] = { label: cfg.label, file, counts: data.counts };
    console.log(`${key}: ${data.counts.tcgplayer} TCGplayer + ${data.counts.cardmarket} Cardmarket (${((Date.now() - t) / 1000).toFixed(0)} s)`);
  }
  await writeFile(join(OUT, "index.json"), JSON.stringify(index, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
