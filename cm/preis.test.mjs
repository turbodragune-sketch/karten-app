// node cm/preis.test.mjs – Cardmarket-Preismodul mit Beispieldaten (ohne Netz)
import assert from 'node:assert/strict';
import { getPrices, pick, summarize, fromTcgdex, matchRows, _setFetchJson } from './preis.js';

const P = (low, avg, trend, a1, a7, a30, f = [0, 0, 0, 0, 0, 0]) => [low, avg, trend, a1, a7, a30, ...f];
const files = {
  'mtg/73.json': { 1073: P(0.5, 1.2, 1.1, 1.0, 1.3, 1.25, [2, 3, 2.8, 0, 0, 3.1]) },
  'onepiece.json': { exp: { 9: ['OP01', 'OP01'] }, rows: [
    ['Roronoa Zoro (OP01-001)', 690368, 9, ...P(0.8, 2.04, 2.09, 0, 1.68, 1.9)],
    ['Roronoa Zoro (OP01-001)', 690369, 9, ...P(500, 528.75, 572.9, 0, 577, 560)],
    ['Usopp (OP01-004)', 690370, 9, ...P(0.02, 0.11, 0.1, 0, 0.1, 0.1)]] },
  'lorcana.json': { exp: { 1: ['The First Chapter', '1'], 2: ['Rise of the Floodborn', '2'] }, rows: [
    ['Elsa - Snow Queen', 10, 1, ...P(1, 2, 2, 0, 0, 2)], ['Elsa - Snow Queen', 11, 1, ...P(900, 1000, 1100, 0, 0, 1050)],
    ['Elsa - Snow Queen', 12, 2, ...P(5, 6, 6, 0, 0, 6)]] },
};
_setFetchJson(async (url) => { const k = url.split('/cmdaten/')[1]; if (!files[k]) throw new Error('404'); return files[k]; });

// Magic über Cardmarket-ID
let r = await getPrices({ game: 'mtg', name: 'Sol Ring', cmId: 1073 });
assert.equal(r.low, 0.5); assert.equal(r.avg, 1.2); assert.equal(r.high, 1.3); assert.equal(r.cm.foil.trend, 2.8);
r = await getPrices({ game: 'mtg', name: 'Sol Ring', cmId: 1073, foil: true });
assert.equal(r.low, 2); assert.equal(r.avg, 3); assert.equal(r.useFoil, true);
assert.equal(pick(r, 'high').value, 3.1);

// Pokémon über TCGdex-Daten
r = await getPrices({ game: 'pokemon', name: 'Glurak', cmData: { avg: 10, low: 7, trend: 11, avg1: 9, avg7: 10.5, avg30: 12, 'avg-holo': 0 } });
assert.deepEqual([r.low, r.avg, r.high], [7, 10, 12]); assert.equal(r.foilLabel, 'Reverse Holo'); assert.equal(r.cm.foil, null);
assert.equal(fromTcgdex({}), null);

// One Piece: normale Version = günstigste, Parallel = teuerste
r = await getPrices({ game: 'onepiece', name: 'Roronoa Zoro', number: 'OP01-001' });
assert.equal(r.idProduct, 690368); assert.equal(r.versions.length, 2); assert.equal(r.versions[0].expansion, 'OP01');
r = await getPrices({ game: 'onepiece', name: 'Roronoa Zoro', number: 'OP01-001', variante: 'Parallel' });
assert.equal(r.idProduct, 690369);
r = await getPrices({ game: 'onepiece', name: 'Roronoa Zoro', number: 'OP01-001', cmPick: 690369 });
assert.equal(r.idProduct, 690369, 'vom Nutzer gewählte Version');

// Lorcana: Set aus der Erkennung, Enchanted über Nummer
r = await getPrices({ game: 'lorcana', name: 'Elsa – Snow Queen', setCode: '1', number: '42' });
assert.equal(r.idProduct, 10);
r = await getPrices({ game: 'lorcana', name: 'Elsa – Snow Queen', setCode: '1', number: '207' });
assert.equal(r.idProduct, 11);
r = await getPrices({ game: 'lorcana', name: 'Elsa – Snow Queen', setCode: '2', number: '42' });
assert.equal(r.idProduct, 12);

assert.equal(await getPrices({ game: 'yugioh', name: 'x' }), null);
assert.equal(summarize(null), null);
console.log('cm/preis: alle Tests ok');
