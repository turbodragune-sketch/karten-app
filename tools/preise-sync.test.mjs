// node tools/preise-sync.test.mjs – Sync + preis.js mit simuliertem Netz
import assert from "node:assert/strict";
globalThis.localStorage = (() => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => (m[k] = String(v)) }; })();
const routes = [];
globalThis.fetch = async (url) => {
  const r = routes.find(([re]) => re.test(String(url)));
  return r ? { ok: true, status: 200, json: async () => structuredClone(r[1]) } : { ok: false, status: 404, json: async () => ({}) };
};
routes.push([/products_singles_19/, { version: 1, products: [
  { idProduct: 1, name: "Elsa - Spirit of Winter", idExpansion: 10 },
  { idProduct: 2, name: "Elsa - Spirit of Winter", idExpansion: 11 },
  { idProduct: 3, name: "Mickey Mouse - Brave Little Tailor", idExpansion: 10 } ] }]);
routes.push([/price_guide_19/, { version: 1, priceGuides: [
  { idProduct: 1, low: 40, avg: 50, trend: 52, "avg-foil": 120, "low-foil": 100 },
  { idProduct: 2, low: 20, avg: 30, trend: 31 },
  { idProduct: 3, low: 1, avg: 2 } ] }]);
routes.push([/tcgcsv\.com\/tcgplayer\/71\/groups/, { results: [{ groupId: 5, name: "The First Chapter", abbreviation: "1" }] }]);
routes.push([/tcgcsv\.com\/tcgplayer\/71\/5\/products/, { results: [
  { productId: 100, name: "Elsa - Spirit of Winter", url: "https://tcg/100", extendedData: [{ name: "Number", value: "42/204" }, { name: "Rarity", value: "Legendary" }] },
  { productId: 101, name: "Elsa - Spirit of Winter (Enchanted)", url: "https://tcg/101", extendedData: [{ name: "Number", value: "207/204" }] },
  { productId: 102, name: "The First Chapter Booster Box", extendedData: [] } ] }]);
routes.push([/tcgcsv\.com\/tcgplayer\/71\/5\/prices/, { results: [
  { productId: 100, subTypeName: "Normal", lowPrice: 45, midPrice: 55, highPrice: 70, marketPrice: 50 },
  { productId: 100, subTypeName: "Cold Foil", lowPrice: 90, midPrice: 110, highPrice: 900, marketPrice: 100 },
  { productId: 101, subTypeName: "Normal", lowPrice: 1500, marketPrice: 1600 },
  { productId: 102, subTypeName: "Normal", marketPrice: 140 } ] }]);

const { buildGame, GAMES } = await import("./preise-sync.mjs");
const lor = await buildGame("lorcana", GAMES.lorcana);
assert.equal(lor.counts.cardmarket, 3);
assert.equal(lor.counts.tcgplayer, 2); // Booster Box rausgefiltert
assert.equal(lor.cards["elsa spirit of winter"].length, 4); // 2 TCG (inkl. Enchanted-Basisname) + 2 CM

// preis.js liest die erzeugten Dateien
routes.push([/frankfurter/, { rates: { EUR: 0.9 } }]);
routes.push([/data\/preise\/index\.json/, { games: { lorcana: { file: "lorcana.json" } } }]);
routes.push([/data\/preise\/lorcana\.json/, lor]);
const P = await import("../preis/preis.js");

const a = await P.getPrices({ game: "Disney Lorcana", name: "Elsa - Spirit of Winter", number: "42/204" });
// CM: 2 Drucke (low 20, avg 40) ; TCG Nr. 42 normal: low 40.5 avg 45 high 63
assert.deepEqual(a.sources.map((s) => s.source), ["Cardmarket (Preisliste)", "TCGplayer (via TCGCSV)"]);
assert.equal(a.low, 20); assert.equal(a.high, 63); assert.equal(a.avg, 42.5);
assert.equal(a.sources[1].url, "https://tcg/100");

const f = await P.getPrices({ game: "lorcana", name: "Elsa - Spirit of Winter", number: "42", foil: true });
assert.equal(f.sources[1].rawHigh, 810); // 900 $ Ausreißer nicht im Höchstpreis
assert.equal(f.high, 90);

assert.equal(await P.getPrices({ game: "lorcana", name: "Gibt es nicht" }), null);
assert.equal(await P.getPrices({ game: "sports", name: "Michael Jordan" }), null);
console.log("Sync-Tests bestanden ✓");
