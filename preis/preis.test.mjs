// Tests mit simuliertem Netz: node preis.test.mjs
import assert from "node:assert/strict";

const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)), removeItem: (k) => delete store[k] };

const routes = [];
const calls = [];
globalThis.fetch = async (url) => {
  calls.push(url);
  const r = routes.find(([re]) => re.test(url));
  if (!r) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => r[1] };
};
routes.push([/frankfurter/, { rates: { EUR: 0.9 } }]);
routes.push([/scryfall\.com\/cards\/2xm\/141/, {
  name: "Lightning Bolt", scryfall_uri: "https://scryfall.com/x",
  prices: { usd: "2.00", usd_foil: "5.00", eur: "1.50", eur_foil: "4.00" },
  purchase_uris: { cardmarket: "https://cm/x", tcgplayer: "https://tcg/x" },
}]);
routes.push([/tcgdex\.net\/v2\/en\/cards\?/, [{ id: "swsh3-20", localId: "020", name: "Charizard V" }, { id: "swsh3-19", localId: "19", name: "Charizard V" }]]);
routes.push([/tcgdex\.net\/v2\/en\/cards\/swsh3-20/, {
  name: "Charizard V",
  pricing: {
    cardmarket: { unit: "EUR", avg: 10, low: 6, trend: 11, "avg-holo": 20, "low-holo": 15 },
    tcgplayer: { unit: "USD", holofoil: { lowPrice: 8, midPrice: 12, highPrice: 30, marketPrice: 11 } },
  },
}]);
routes.push([/ygoprodeck.*name=Dark/, { data: [{ name: "Dark Magician", card_prices: [{ cardmarket_price: "0.50", tcgplayer_price: "1.00", ebay_price: "3.00", amazon_price: "99", coolstuffinc_price: "0.40" }], card_sets: [{ set_code: "LOB-EN005", set_price: "20.00" }] }] }]);

routes.push([/tcgdex\.net\/v2\/en\/sets\/swsh3\/19/, { name: "Charizard V", pricing: { cardmarket: { unit: "EUR", avg: 7.57, low: 2.99, trend: 10.32, "avg-holo": null, "avg7-holo": 12.29, "trend-holo": 12.36, "low-holo": null }, tcgplayer: { unit: "USD", holofoil: { lowPrice: 5.75, marketPrice: 8.25, midPrice: 9.43, highPrice: 500 } } } }]);
routes.push([/scryfall\.com\/cards\/search/, { data: [{ name: "Lightning Bolt", lang: "de", set: "m10", collector_number: "146", prices: { eur: null, usd: null } }] }]);
routes.push([/scryfall\.com\/cards\/m10\/146/, { name: "Lightning Bolt", lang: "en", prices: { eur: "1.00", usd: null } }]);

const P = await import("./preis.js");

// Modus
assert.equal(P.getMode(), "avg");
P.setMode("high");
assert.equal(store["kartenapp.preismodus"], "high");
assert.throws(() => P.setMode("foo"));
let seen; const off = P.onModeChange((m) => (seen = m)); P.setMode("low"); assert.equal(seen, "low"); off();

// Magic: EUR 1.50, USD 2.00*0.9=1.80
const mtg = await P.getPrices({ game: "mtg", name: "Lightning Bolt", setCode: "2XM", number: "141" });
assert.equal(mtg.sources.length, 2);
assert.deepEqual([mtg.low, mtg.avg, mtg.high], [1.5, 1.65, 1.8]);
assert.equal(P.pick(mtg, "high").label, "Höchstpreis: 1,80 €");
// Cache: zweiter Aufruf ohne Netz
const n = calls.length; await P.getPrices({ game: "mtg", name: "Lightning Bolt", setCode: "2XM", number: "141" }); assert.equal(calls.length, n);
// Foil
const mtgF = await P.getPrices({ game: "mtg", name: "Lightning Bolt", setCode: "2xm", number: "141", foil: true }, { noCache: true });
assert.deepEqual([mtgF.low, mtgF.high], [4, 4.5]);

// Pokémon holo: CM low15 avg20; TCG low 7.2 avg 9.9 high 27
const pk = await P.getPrices({ game: "pokemon", name: "Charizard V", number: "20/189", foil: true });
assert.deepEqual([pk.low, pk.avg, pk.high], [7.2, 14.95, 27]);
assert.match(pk.sources[1].source, /holofoil/);

// Yu-Gi-Oh: Amazon ignoriert, Druck LOB-EN005 dazu
const yg = await P.getPrices({ game: "yugioh", name: "Dark Magician", setCode: "LOB", number: "EN005" });
assert.ok(!yg.sources.some((s) => s.source.startsWith("Amazon")));
assert.equal(yg.sources.length, 5);
assert.equal(yg.high, 18);
assert.equal(yg.low, 0.36);

// Unbekanntes Spiel -> null, getPrice nutzt webPrices
assert.equal(await P.getPrices({ game: "lorcana", name: "Elsa" }), null);
const web = { currency: "EUR", low: 1, avg: 2, high: 3, sources: [] };
const r = await P.getPrice({ game: "lorcana", name: "Elsa", webPrices: web }, "avg");
assert.equal(r.value, 2);
assert.equal(P.pick(null).label, "Kein Preis gefunden");

// Echte TCGdex-Struktur: Holo-Durchschnitt fehlt -> avg7-holo; 500-$-Ausreißer fliegt aus "high"
const pk2 = await P.getPrices({ game: "pokemon", name: "Charizard V", setCode: "swsh3", number: "019", foil: true });
assert.equal(pk2.sources[0].avg, 12.29);
assert.equal(pk2.sources[1].rawHigh, 450);
assert.equal(pk2.high, 12.29);

// Deutscher Magic-Name ohne Preise -> englischer Druck
const de = await P.getPrices({ game: "mtg", name: "Blitzschlag", language: "de" });
assert.equal(de.avg, 1);

console.log("Alle Tests bestanden ✓");
