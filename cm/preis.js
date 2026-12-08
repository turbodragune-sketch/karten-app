// preis.js (Cardmarket-Scanner) – Preise ausschließlich von Cardmarket.
// Magic: Cardmarket-Preisguide über die Cardmarket-Produkt-ID aus Scryfall (Datei im Branch cmdaten).
// Pokémon: Cardmarket-Werte, die TCGdex mit jeder Karte mitliefert (live).
// Lorcana, One Piece: Cardmarket-Produktliste + Preisguide (Branch cmdaten), Zuordnung über Name, Code, Erweiterung.
// Exporte wie das Preismodul der Haupt-App: getPrices, pick, getMode, setMode, onModeChange, MODES.

export const MODES = ['avg', 'high', 'low'];
export const config = { dataBase: 'https://raw.githubusercontent.com/turbodragune-sketch/karten-app/cmdaten/', ttl: 12 * 3600e3 };
export const FIELDS = ['low', 'avg', 'trend', 'avg1', 'avg7', 'avg30'];
const CM_SLUG = { mtg: 'Magic', pokemon: 'Pokemon', lorcana: 'Lorcana', onepiece: 'OnePiece' };
const KEY = 'cmscan.preismodus';
const fns = [];
export function getMode() { try { const m = localStorage.getItem(KEY); return MODES.includes(m) ? m : 'avg'; } catch { return 'avg'; } }
export function setMode(m) { if (!MODES.includes(m)) return; try { localStorage.setItem(KEY, m); } catch {} fns.forEach((f) => f(m)); }
export function onModeChange(f) { fns.push(f); }
export function pick(p, mode = getMode()) { return { value: p ? p[mode] ?? null : null, mode, currency: 'EUR' }; }

export const norm = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const base = (s) => norm(String(s || '').replace(/\s*\([^)]*\)/g, ' '));
const codeKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
const num = (v) => { const x = typeof v === 'string' ? parseFloat(v) : v; return typeof x === 'number' && isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : null; };

// P-Array aus der Datei (12 Werte) -> { normal: {low, avg, …}, foil: {…} }
export function fromArray(a) {
  const part = (o) => { const r = {}; FIELDS.forEach((f, i) => { r[f] = num(a[o + i]); }); return Object.values(r).some((v) => v != null) ? r : null; };
  return { normal: part(0), foil: part(6) };
}
// TCGdex pricing.cardmarket -> gleiche Form (holo = Reverse Holo bei Pokémon)
export function fromTcgdex(c) {
  if (!c) return null;
  const part = (suf) => { const r = {}; FIELDS.forEach((f) => { r[f] = num(c[f + suf]); }); return Object.values(r).some((v) => v != null) ? r : null; };
  const out = { normal: part(''), foil: part('-holo') };
  return out.normal || out.foil ? out : null;
}

// Anzeige-Werte: Tief = „ab“-Preis, Ø = durchschnittlicher Verkaufspreis, Hoch = höchster Cardmarket-Durchschnitt
export function summarize(v) {
  if (!v) return null;
  const avgs = [v.avg, v.trend, v.avg1, v.avg7, v.avg30].filter((x) => x != null);
  const mid = v.avg ?? v.trend ?? v.avg30 ?? v.avg7 ?? null;
  if (mid == null && v.low == null) return null;
  return { low: v.low ?? mid, avg: mid ?? v.low, high: avgs.length ? Math.max(...avgs) : mid ?? v.low };
}

/* ---------- Daten laden (mit Zwischenspeicher) ---------- */
const mem = new Map();
async function getJson(url) {
  if (mem.has(url)) return mem.get(url);
  const p = (async () => {
    let cache = null;
    try { cache = await caches.open('cmscan-daten'); const hit = await cache.match(url); if (hit && Date.now() - Number(hit.headers.get('x-saved') || 0) < config.ttl) return hit.json(); } catch {}
    try {
      const r = await fetch(url); if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      try { await cache?.put(url, new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json', 'x-saved': String(Date.now()) } })); } catch {}
      return d;
    } catch (e) { try { const old = await cache?.match(url); if (old) return old.json(); } catch {} throw e; }
  })();
  mem.set(url, p); p.catch(() => mem.delete(url));
  return p;
}
export const _setFetchJson = (f) => { getJsonImpl = f; };
let getJsonImpl = getJson;

/* ---------- Zuordnung Lorcana / One Piece ---------- */
const PREMIUM = /enchanted|alternat|parallel|manga|gold|special|\bsp\b|treasure|foil|iconic|epic|promo/i;
// rows: [name, idProduct, idExpansion, ...P]
export function matchRows(d, card) {
  const rows = d?.rows || []; const exp = d?.exp || {};
  let hits = [];
  if (card.game === 'onepiece') {
    const code = codeKey(card.number || card.code);
    if (code.length >= 5) hits = rows.filter((r) => { const m = /\(([A-Z]+\d*-\d{3})\)/i.exec(r[0]); return m && codeKey(m[1]) === code; });
    const n = base(card.nameEn || card.name);
    if (hits.length > 1 && n) { const byName = hits.filter((r) => base(r[0]) === n); if (byName.length) hits = byName; }
    if (!hits.length && n) hits = rows.filter((r) => base(r[0]) === n);
  } else {
    const n = base(card.nameEn || card.name);
    hits = rows.filter((r) => base(r[0]) === n);
    if (!hits.length) { const n2 = norm(card.nameEn || card.name); hits = rows.filter((r) => norm(r[0]).startsWith(n2)); }
    // Erweiterung aus der Erkennung (Lorcast-Set) bevorzugen
    const sc = String(card.setCode || ''), sn = norm(card.setName);
    const inSet = hits.filter((r) => { const e = exp[r[2]]; return e && ((sc && e[1] === sc) || (sn && norm(e[0]) === sn)); });
    if (inSet.length) hits = inSet;
  }
  const versions = hits.map((r) => {
    const v = fromArray(r.slice(3)); const s = summarize(v.normal) || summarize(v.foil);
    return { idProduct: r[1], name: r[0], expansion: exp[r[2]]?.[0] || null, expCode: exp[r[2]]?.[1] || null, values: v, ref: s?.avg ?? s?.low ?? null };
  });
  // Standard: normale Version = günstigste; Sonderversion (Enchanted, Parallel, Alt Art …) = teuerste
  const premium = PREMIUM.test([card.variante, card.rarity].filter(Boolean).join(' ')) || (card.game === 'lorcana' && Number(String(card.number).split('/')[0]) > 204);
  const priced = versions.filter((x) => x.ref != null).sort((a, b) => a.ref - b.ref);
  let chosen = versions.find((x) => String(x.idProduct) === String(card.cmPick)) || (premium ? priced[priced.length - 1] : priced[0]) || versions[0] || null;
  return { versions, chosen };
}

const searchUrl = (card, lang) => `https://www.cardmarket.com/${lang}/${CM_SLUG[card.game] || 'Magic'}/Products/Search?searchString=${encodeURIComponent([card.nameEn || card.name, card.game === 'onepiece' ? card.number : ''].filter(Boolean).join(' '))}`;

/* ---------- Hauptfunktion ---------- */
// Ergebnis: { currency, low, avg, high, cm: {normal, foil}, foilLabel, useFoil, idProduct, url, versions, sources, updatedAt } oder null
export async function getPrices(card, { lang = 'de' } = {}) {
  if (!card || !CM_SLUG[card.game]) return null;
  let values = null, idProduct = card.cmId || null, versions = [], updatedAt = null;
  if (card.game === 'pokemon') {
    values = fromTcgdex(card.cmData); updatedAt = card.cmData?.updated || null; idProduct = card.cmData?.idProduct || null;
  } else if (card.game === 'mtg') {
    if (card.cmId) {
      const shard = await getJsonImpl(`${config.dataBase}mtg/${Number(card.cmId) % 100}.json`).catch(() => null);
      const a = shard?.[card.cmId]; if (a) values = fromArray(a);
    }
    if (!values && card.cmData) values = card.cmData; // Ersatz: Scryfall-EUR (= Cardmarket-Trend)
  } else {
    const d = await getJsonImpl(`${config.dataBase}${card.game}.json`).catch(() => null);
    if (d) {
      const m = matchRows(d, card); updatedAt = d.updatedAt;
      versions = m.versions.map((x) => ({ idProduct: x.idProduct, name: x.name, expansion: x.expansion, ref: x.ref }));
      if (m.chosen) { values = m.chosen.values; idProduct = m.chosen.idProduct; }
    }
  }
  if (!values || (!values.normal && !values.foil)) return null;
  const useFoil = !!(card.foil && values.foil) || !values.normal;
  const s = summarize(useFoil ? values.foil : values.normal);
  if (!s) return null;
  const url = (typeof card.cmUrl === 'string' && /^https:\/\//.test(card.cmUrl)) ? card.cmUrl : searchUrl(card, lang);
  return {
    currency: 'EUR', ...s, cm: values, useFoil, foilLabel: card.game === 'pokemon' ? 'Reverse Holo' : 'Foil', idProduct, url, versions,
    sources: [{ source: 'Cardmarket', url, price: s.avg, low: s.low, avg: s.avg, high: s.high }],
    updatedAt: updatedAt || new Date().toISOString(),
  };
}

export default { MODES, getMode, setMode, onModeChange, pick, getPrices };
