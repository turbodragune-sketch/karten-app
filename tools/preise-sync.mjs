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
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "preise");
const CM = "https://downloads.s3.cardmarket.com/productCatalog";
const TCGCSV = "https://tcgcsv.com/tcgplayer";

// Schlüssel = card.game aus der Erkennung. cm = Cardmarket idGame, tcg = TCGplayer-Kategorie.
// Gesicherte Cardmarket-IDs: 18 One Piece, 19 Lorcana, 22 Riftbound (aus öffentlichen Projekten).
// Weitere IDs mit --probe ermitteln und hier eintragen.
export const GAMES = {
  lorcana:     { label: "Disney Lorcana",              cm: 19,   tcg: 71 },
  onepiece:    { label: "One Piece Card Game",         cm: 18,   tcg: 68 },
  riftbound:   { label: "Riftbound",                   cm: 22,   tcg: 89 },
  fab:         { label: "Flesh and Blood",             cm: null, tcg: 62 },
  digimon:     { label: "Digimon Card Game",           cm: null, tcg: 63 },
  swu:         { label: "Star Wars Unlimited",         cm: null, tcg: 79 },
  dbsfw:       { label: "Dragon Ball Super Fusion World", cm: null, tcg: 80 },
  dbs:         { label: "Dragon Ball Super CCG",       cm: null, tcg: 27 },
  vanguard:    { label: "Cardfight!! Vanguard",        cm: null, tcg: 16 },
  weiss:       { label: "Weiß Schwarz",                cm: null, tcg: 20 },
  fow:         { label: "Force of Will",               cm: null, tcg: 17 },
  gundam:      { label: "Gundam Card Game",            cm: null, tcg: 86 },
  unionarena:  { label: "Union Arena",                 cm: null, tcg: 81 },
  sorcery:     { label: "Sorcery: Contested Realm",    cm: null, tcg: 77 },
  grandarchive:{ label: "Grand Archive",               cm: null, tcg: 74 },
  shadowverse: { label: "Shadowverse Evolve",          cm: null, tcg: 73 },
  metazoo:     { label: "MetaZoo",                     cm: null, tcg: 66 },
  pokemonjp:   { label: "Pokémon (Japan)",             cm: null, tcg: 85 },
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

const r2 = (v) => (typeof v === "number" && v > 0 ? Math.round(v * 100) / 100 : undefined);
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null) delete o[k]; return o; };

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
    out.push(clean({
      name: p.name,
      cmId: p.idProduct,
      cmExp: p.idExpansion,
      cm: clean({
        low: r2(g.low), avg: r2(g.avg), trend: r2(g.trend), avg7: r2(g.avg7), avg30: r2(g.avg30),
        lowF: r2(g["low-foil"]), avgF: r2(g["avg-foil"]), trendF: r2(g["trend-foil"]),
      }),
    }));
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
      const variants = (byId.get(p.productId) || []).map((pr) => clean({
        sub: pr.subTypeName, low: r2(pr.lowPrice), mid: r2(pr.midPrice), high: r2(pr.highPrice), market: r2(pr.marketPrice),
      })).filter((v) => v.low || v.mid || v.market);
      if (!variants.length) continue;
      out.push(clean({
        name: p.name,
        set: grp.name,
        setCode: grp.abbreviation || undefined,
        num: ext.Number || undefined,
        rarity: ext.Rarity || undefined,
        tpId: p.productId,
        url: p.url,
        tp: variants,
      }));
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
  // Index nach normalisiertem Namen. TCGplayer hängt teils " (Enchanted)" o.ä. an -> Basisname zusätzlich.
  const cards = {};
  const add = (n, entry) => { if (!n) return; (cards[n] ||= []).push(entry); };
  for (const c of tpCards) {
    const n = norm(c.name);
    add(n, c);
    const base = norm(c.name.replace(/\s*[\(\[].*?[\)\]]\s*/g, " ").replace(/\s+-\s+\S+$/, ""));
    if (base && base !== n) add(base, c);
  }
  for (const c of cmCards) add(norm(c.name), c);
  return { game: key, label: cfg.label, updatedAt: new Date().toISOString(), counts: { cardmarket: cmCards.length, tcgplayer: tpCards.length }, cards };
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
