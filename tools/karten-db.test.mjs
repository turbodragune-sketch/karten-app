// node tools/karten-db.test.mjs – Kartendatenbank mit Beispieldaten (ohne Netz)
import assert from 'node:assert/strict';
import { buildFiles, safeSet, SOURCES } from './karten-db.mjs';

const src = { label: 'Test', sets: new Map([['sv05', { code: 'sv05', name: 'Temporal Forces', year: 2024, total: 2 }]]),
  cards: [{ id: 'sv05-111', set: 'sv05', n: 'Pikachu', nd: 'Pikachu', num: '111/162' }, { id: 'sv05-112', set: 'sv05', n: 'Charizard', nd: 'Glurak', num: '112/162' }] };
const f = buildFiles('pokemon', src);
assert.deepEqual(Object.keys(f).sort(), ['pokemon/index.json', 'pokemon/sv05.json']);
assert.equal(f['pokemon/sv05.json'].cards['sv05-112'].nd, 'Glurak');
assert.equal(f['pokemon/sv05.json'].cards['sv05-112'].set, undefined, 'Set steht nur einmal in der Datei');
assert.deepEqual(f['pokemon/index.json'].sets.sv05, ['Temporal Forces', 2024, 2, 'sv05']);
assert.deepEqual(f['pokemon/index.json'].names[1], ['Charizard', 'sv05-112']);
assert.deepEqual(f['pokemon/index.json'].names[2], ['Glurak', 'sv05-112'], 'deutscher Name auch in der Namensliste');
assert.equal(safeSet('OP-01/Romance Dawn'), 'op-01_romance_dawn');

// One Piece aus einer echten Preisdatei (falls vorhanden)
import fs from 'node:fs';
if (fs.existsSync('/tmp/bd/pd-onepiece.json')) {
  globalThis.fetch = async () => ({ ok: true, json: async () => JSON.parse(fs.readFileSync('/tmp/bd/pd-onepiece.json')) });
  const op = await SOURCES.onepiece();
  assert.ok(op.cards.length > 1000);
  const files = buildFiles('onepiece', op);
  console.log('One Piece:', op.cards.length, 'Karten,', op.sets.size, 'Sets, Beispiel', JSON.stringify(op.cards[0]));
}
console.log('karten-db: alle Tests ok');
