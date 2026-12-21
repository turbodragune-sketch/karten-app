// node sammlung.test.mjs
import assert from 'node:assert/strict';
import { collKey, normalize, addScan, updateItem, setQty, totalCount, Kartenwechsel } from './sammlung.js';

const pika = { game: 'pokemon', name: 'Pikachu', nameEn: 'Pikachu', setCode: 'sv1', number: '025/198', language: 'de' };
const pika2 = { ...pika, number: '25' };
const glurak = { game: 'pokemon', name: 'Glurak', nameEn: 'Charizard', setCode: 'sv1', number: '6', language: 'de' };

assert.equal(collKey(pika), collKey(pika2), 'führende Nullen und /Gesamtzahl egal');
assert.notEqual(collKey(pika), collKey({ ...pika, language: 'en' }), 'Sprache zählt');
assert.notEqual(collKey(pika), collKey({ ...pika, foil: true }), 'Foil zählt');

// Migration: doppelte Einträge zusammenlegen
const old = [{ id: 'a', card: pika }, { id: 'b', card: glurak }, { id: 'c', card: pika2, thumb: 'x' }];
const n = normalize(old);
assert.equal(n.changed, true); assert.equal(n.list.length, 2); assert.equal(n.list[0].qty, 2); assert.equal(totalCount(n.list), 3);
assert.equal(normalize(n.list).changed, false);

// Scannen: gleiche Karte -> Anzahl
let r = addScan([], { id: '1', card: pika }); assert.equal(r.qty, 1);
r = addScan(r.list, { id: '2', card: glurak }); r = addScan(r.list, { id: '3', card: pika2 });
assert.equal(r.id, '1'); assert.equal(r.qty, 2); assert.equal(r.list.length, 2); assert.equal(r.list[0].id, '1', 'zuletzt gescannt oben');

// Korrektur: gezählter Scan (Pikachu, Anzahl 2) war eigentlich Glurak -> genau 1 wandert
let u = updateItem(r.list, '1', { card: glurak }, true);
assert.equal(u.id, '2'); assert.equal(u.qty, 2); assert.equal(u.list.find((x) => x.id === '1').qty, 1); assert.equal(totalCount(u.list), 3);
// Korrektur zu einer neuen Karte, alter Eintrag hatte nur diesen Scan -> Eintrag wird umbenannt
u = updateItem([{ id: '9', card: pika, qty: 1 }], '9', { card: { ...pika, language: 'en' } }, true);
assert.equal(u.list.length, 1); assert.equal(u.id, '9'); assert.equal(u.list[0].card.language, 'en');
// Aus der Sammlung geöffnet (nicht gezählt), Druck korrigiert -> alle 3 wandern
u = updateItem([{ id: '9', card: pika, qty: 3 }], '9', { card: glurak }, false);
assert.equal(u.list.length, 1); assert.equal(u.qty, 3);
// Preise speichern lässt Anzahl unverändert
u = updateItem([{ id: '9', card: pika, qty: 3 }], '9', { card: pika, prices: { avg: 1 } }, true);
assert.equal(u.qty, 3); assert.equal(u.list[0].prices.avg, 1);

assert.equal(setQty(u.list, '9', 0).length, 0); assert.equal(setQty(u.list, '9', 5)[0].qty, 5);

// Kartenwechsel
const img = (v, noise = 0) => Float32Array.from({ length: 400 }, (_, i) => v + ((i * 7919) % 13) * noise);
const w = new Kartenwechsel();
assert.equal(w.changed, true, 'am Anfang darf gezählt werden');
w.arm(img(100, 1));
for (let i = 0; i < 20; i++) w.feed(img(100 + (i % 3) * 4, 1)); // Wackeln, Licht
assert.equal(w.changed, false, 'leichtes Wackeln ist kein Wechsel');
w.feed(img(200)); w.feed(img(200)); w.feed(img(100, 1)); for (let i = 0; i < 4; i++) w.feed(img(200));
assert.equal(w.changed, false, 'kurzer Ruck ist kein Wechsel');
w.feed(img(200));
assert.equal(w.changed, true, 'Bild lange anders = Wechsel');
w.arm(img(100, 1));
assert.equal(w.looksDifferent(img(101, 1)), false); assert.equal(w.looksDifferent(img(160)), true);
console.log('sammlung: alle Tests ok');
