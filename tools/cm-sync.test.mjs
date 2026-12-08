// node tools/cm-sync.test.mjs
import assert from 'node:assert/strict';
import { pOf, shardPrices, onePieceExpansions, lorcanaExpansions, gameRows, SHARDS } from './cm-sync.mjs';

const p = pOf({ low: 1.234, avg: 2, trend: 3, avg1: 0, avg7: null, avg30: 4, 'low-foil': 5, 'avg-foil': 6 });
assert.deepEqual(p, [1.23, 2, 3, 0, 0, 4, 5, 6, 0, 0, 0, 0]);

const sh = shardPrices(new Map([[101, p], [201, p], [5, p.map(() => 0)]]));
assert.equal(sh.length, SHARDS);
assert.deepEqual(Object.keys(sh[1]), ['101', '201']);
assert.deepEqual(sh[5], {}, 'leere Preise weglassen');

const op = onePieceExpansions([
  { name: 'Roronoa Zoro (OP01-001)', idExpansion: 9 }, { name: 'Usopp (OP01-004)', idExpansion: 9 }, { name: 'Luffy (ST01-001)', idExpansion: 9 },
  { name: 'Nami (OP02-010)', idExpansion: 10 },
]);
assert.deepEqual(op, { 9: ['OP01', 'OP01'], 10: ['OP02', 'OP02'] });

const fake = async (url) => (url.endsWith('/sets') ? { results: [{ id: 's1', name: 'The First Chapter', code: '1' }, { id: 's2', name: 'Rise of the Floodborn', code: '2' }] }
  : url.includes('/s1/') ? [{ name: 'Elsa', version: 'Snow Queen' }, { name: 'Stitch', version: 'Rock Star' }, { name: 'Mickey Mouse', version: 'Brave Little Tailor' }]
  : [{ name: 'Elsa', version: 'Spirit of Winter' }, { name: 'Belle', version: 'Inventor' }]);
const lx = await lorcanaExpansions([
  { name: 'Elsa - Snow Queen', idExpansion: 1 }, { name: 'Stitch - Rock Star', idExpansion: 1 }, { name: 'Mickey Mouse - Brave Little Tailor', idExpansion: 1 },
  { name: 'Elsa - Spirit of Winter', idExpansion: 2 }, { name: 'Belle - Inventor', idExpansion: 2 }, { name: 'Unbekannt - X', idExpansion: 3 },
], fake);
assert.deepEqual(lx, { 1: ['The First Chapter', '1'], 2: ['Rise of the Floodborn', '2'] });

const rows = gameRows([{ name: 'A', idProduct: 7, idExpansion: 1 }, { name: 'B', idProduct: 8 }], new Map([[7, p]]));
assert.deepEqual(rows[0], ['A', 7, 1, ...p]);
assert.equal(rows[1][2], 0); assert.equal(rows[1].length, 15);
console.log('cm-sync: alle Tests ok');
