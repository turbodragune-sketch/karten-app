// Sammlung: jede Karte steht nur einmal darin, doppelt gescannte Karten bekommen eine Anzahl (qty).
// Reine Funktionen ohne DOM (in Node testbar: sammlung.test.mjs). Gleiche Datei in cm/.

const low = (s) => String(s ?? '').trim().toLowerCase();
const numOf = (n) => String(n ?? '').split('/')[0].trim().replace(/^0+(?=\d)/, '').toLowerCase();

// Was eine Karte in der Sammlung eindeutig macht: Spiel, Name (englisch, falls bekannt), Set, Nummer, Foil, Sprache
export function collKey(c) {
  if (!c) return '';
  return [low(c.game), low(c.nameEn || c._enName || c.name), low(c.setCode), numOf(c.number), c.foil ? 'foil' : '', low(c.variante), low(c.language)].join('|');
}
export const qtyOf = (x) => Math.max(1, Math.round(Number(x?.qty) || 1));
export const totalCount = (list) => list.reduce((s, x) => s + qtyOf(x), 0);

// Ältere Sammlungen: doppelte Einträge zu einem Eintrag mit Anzahl zusammenlegen
export function normalize(list) {
  const out = []; const byKey = new Map(); let changed = false;
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || !x.card) { changed = true; continue; }
    const k = collKey(x.card);
    const have = byKey.get(k);
    if (have) {
      have.qty = qtyOf(have) + qtyOf(x); changed = true;
      if (!have.thumb && x.thumb) have.thumb = x.thumb;
      if (!have.prices && x.prices) have.prices = x.prices;
      continue;
    }
    if (x.qty !== qtyOf(x)) { x.qty = qtyOf(x); changed = true; }
    byKey.set(k, x); out.push(x);
  }
  return { list: out, changed };
}

// Neuer Scan: gleiche Karte schon da -> Anzahl +1, sonst neuer Eintrag oben
export function addScan(list, item) {
  const k = collKey(item.card);
  const i = list.findIndex((x) => collKey(x.card) === k);
  const now = item.savedAt || new Date().toISOString();
  if (i >= 0) {
    const x = list[i];
    const next = { ...x, qty: qtyOf(x) + 1, lastAt: now, prices: item.prices || x.prices, thumb: x.thumb || item.thumb };
    return { list: [next, ...list.slice(0, i), ...list.slice(i + 1)], id: x.id, qty: next.qty, isNew: false };
  }
  const next = { ...item, qty: 1, savedAt: now, lastAt: now };
  return { list: [next, ...list], id: next.id, qty: 1, isNew: true };
}

// Eintrag mit neuen Daten speichern (Preise, Sprache, anderer Druck nach Korrektur).
// counted = dieser Scan hat dem Eintrag gerade 1 hinzugefügt: bei geänderter Karte wandert genau diese 1 Karte um.
export function updateItem(list, id, data, counted) {
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return addScan(list, { ...data, id });
  const x = list[i];
  const k = collKey(data.card);
  if (collKey(x.card) === k) {
    const next = { ...x, ...data, id: x.id, qty: qtyOf(x), savedAt: x.savedAt };
    const l = list.slice(); l[i] = next; return { list: l, id: x.id, qty: next.qty, isNew: false };
  }
  // Karte hat sich geändert
  const j = list.findIndex((y, n) => n !== i && collKey(y.card) === k);
  const move = counted && qtyOf(x) > 1 ? 1 : qtyOf(x); // nur den eigenen Scan verschieben, der Rest bleibt die alte Karte
  let l = list.slice();
  if (move < qtyOf(x)) l[i] = { ...x, qty: qtyOf(x) - move };
  else l.splice(i, 1);
  if (j >= 0) {
    const y = list[j]; const yi = l.indexOf(y);
    const ny = { ...y, ...data, id: y.id, savedAt: y.savedAt, qty: qtyOf(y) + move, thumb: y.thumb || data.thumb };
    l[yi] = ny; return { list: l, id: y.id, qty: ny.qty, isNew: false };
  }
  const nid = move < qtyOf(x) ? data.newId || Date.now().toString(36) + Math.random().toString(36).slice(2, 5) : x.id;
  const nx = { ...data, id: nid, qty: move, savedAt: move < qtyOf(x) ? data.savedAt || new Date().toISOString() : x.savedAt };
  if (move < qtyOf(x)) l.unshift(nx); else l.splice(Math.min(i, l.length), 0, nx);
  return { list: l, id: nid, qty: move, isNew: move < qtyOf(x) };
}

// Anzahl von Hand ändern (0 = entfernen)
export function setQty(list, id, qty) {
  const q = Math.round(Number(qty) || 0);
  if (q <= 0) return list.filter((x) => x.id !== id);
  return list.map((x) => (x.id === id ? { ...x, qty: q } : x));
}

// Kartenwechsel: nach dem Zählen merkt sich die App das Kamerabild der Karte (kleines Graustufenbild).
// Erst wenn das Bild längere Zeit deutlich anders aussieht (Karte weggenommen, Hand davor, andere Karte),
// darf dieselbe Karte erneut gezählt werden. Leichtes Wackeln zählt nicht.
export class Kartenwechsel {
  constructor({ diff = 32, ticks = 5, sameDiff = 14 } = {}) { this.diff = diff; this.ticks = ticks; this.sameDiff = sameDiff; this.reset(); }
  reset() { this.ref = null; this.away = 0; this.changed = true; this.peak = 0; }
  // Karte gezählt: aktuelles Bild als Bezug merken, ab jetzt nur noch nach Wechsel neu zählen
  arm(g) { this.ref = g ? Float32Array.from(g) : null; this.away = 0; this.changed = !g; this.peak = 0; }
  static diffOf(a, b) {
    if (!a || !b || a.length !== b.length) return 255;
    let s = 0, n = 0; for (let i = 0; i < a.length; i += 2) { s += Math.abs(a[i] - b[i]); n++; }
    return s / n;
  }
  // jedes Kamerabild: true, sobald der Wechsel feststeht
  feed(g) {
    if (this.changed || !this.ref) return this.changed;
    const d = Kartenwechsel.diffOf(g, this.ref);
    this.peak = Math.max(this.peak, d);
    if (d > this.diff) { if (++this.away >= this.ticks) this.changed = true; }
    else this.away = 0;
    return this.changed;
  }
  // Andere Karte erkannt, obwohl noch kein Wechsel feststand: sieht das Bild deutlich anders aus als beim Zählen?
  looksDifferent(g) { return this.changed || !this.ref || Kartenwechsel.diffOf(g, this.ref) > this.sameDiff * 1.5; }
}
