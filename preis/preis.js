// preis.js – Preismodul der Karten App
// ES-Modul ohne Build-Schritt. Holt Online-Preise für eine erkannte Karte
// und wählt je nach Einstellung Durchschnitts-, Höchst- oder Tiefstpreis.
//
// Öffentliche Schnittstelle:
//   getPrices(card)            -> Promise<{currency, low, avg, high, sources, updatedAt} | null>
//   getPrice(card, mode?)      -> Promise<{value, label, currency, mode, prices} | null>
//   pick(prices, mode?)        -> {value, label, currency, mode}
//   getMode() / setMode(m)     -> "avg" | "high" | "low"  (localStorage "kartenapp.preismodus")
//   onModeChange(fn)           -> Abmeldefunktion
//   renderModeSwitch(el, onChange?) -> baut den Umschalter in el
//   MODES, config
//
// card: { game, name, setCode?, setName?, number?, foil?, language?, ... }
//   game: "mtg" | "pokemon" | "yugioh" -> Live-APIs; andere (lorcana, onepiece, fab, …) -> tägliche
//   Preisdateien unter ../data/preise/ (tools/preise-sync.mjs). Ohne Treffer: null (Fallback card.webPrices)
//
// ANNAHMEN (bewusst einfach gehalten, siehe README.md):
//  - Alle Preise sind Referenzpreise für "Near Mint". Der Zustand wird noch nicht eingerechnet.
//  - Zielwährung EUR. USD wird mit dem Tageskurs der EZB (frankfurter.dev) umgerechnet,
//    bei Fehler mit config.usdToEurFallback.
//  - Höchstpreis ohne Ausreißer: Ein einzelnes Höchstangebot zählt nur, wenn es höchstens
//    config.highOutlierFactor-mal so hoch ist wie der typische Preis derselben Quelle
//    (TCGplayer zeigt sonst z.B. 500 $ für eine 8-$-Karte). Infinity schaltet das ab.
//  - Amazon-Preise (YGOPRODeck) werden ignoriert, weil das meist Neuware-Händlerpreise sind.
//  - Ergebnisse werden 24 h im localStorage zwischengespeichert (Quellen aktualisieren täglich).

export const MODES = {
  avg: { label: "Durchschnitt", short: "Ø" },
  high: { label: "Höchstpreis", short: "max" },
  low: { label: "Tiefstpreis", short: "min" },
};

export const config = {
  storageKey: "kartenapp.preismodus",
  cachePrefix: "kartenapp.preiscache.",
  cacheHours: 24,
  currency: "EUR",
  usdToEurFallback: 0.92,
  highOutlierFactor: 3,
  ignoreSources: ["Amazon"],
  timeoutMs: 10000,
  // Täglich erzeugte Preisdateien (tools/preise-sync.mjs) für Spiele ohne Live-API
  // Liegen im Branch "preisdaten" (wird täglich ohne Verlauf neu geschrieben, damit das Repo nicht wächst)
  dataBase: "https://raw.githubusercontent.com/turbodragune-sketch/karten-app/preisdaten/",
};

// Andere Schreibweisen von card.game -> Schlüssel der Preisdateien
export const GAME_ALIASES = {
  "magic": "mtg", "magic the gathering": "mtg", "mtg": "mtg",
  "pokemon": "pokemon", "pokémon": "pokemon", "pkm": "pokemon",
  "yugioh": "yugioh", "yu-gi-oh": "yugioh", "yu-gi-oh!": "yugioh", "ygo": "yugioh",
  "lorcana": "lorcana", "disney lorcana": "lorcana",
  "onepiece": "onepiece", "one piece": "onepiece", "op": "onepiece",
  "fab": "fab", "flesh and blood": "fab",
  "swu": "swu", "star wars unlimited": "swu",
  "digimon": "digimon", "riftbound": "riftbound",
  "dbsfw": "dbsfw", "fusion world": "dbsfw", "dragon ball super fusion world": "dbsfw",
  "dbs": "dbs", "dragon ball super": "dbs",
  "vanguard": "vanguard", "weiss": "weiss", "weiss schwarz": "weiss", "weiß schwarz": "weiss",
  "fow": "fow", "force of will": "fow", "gundam": "gundam", "unionarena": "unionarena", "union arena": "unionarena",
  "sorcery": "sorcery", "grandarchive": "grandarchive", "grand archive": "grandarchive",
  "shadowverse": "shadowverse", "metazoo": "metazoo", "pokemonjp": "pokemonjp",
  "final fantasy": "fftcg", "final fantasy tcg": "fftcg", "fftcg": "fftcg", "cyberpunk": "cyberpunk",
  "battle spirits": "battlespirits", "battle spirits saga": "battlespirits", "star wars destiny": "swdestiny",
  "world of warcraft": "wow", "wow": "wow", "my little pony": "mlp", "mlp": "mlp", "dragoborne": "dragoborne",
  "the spoils": "spoils", "hololive": "hololive", "naruto": "naruto", "godzilla": "godzilla",
  "cookierun": "cookierun", "cookie run": "cookierun", "palworld": "palworld", "elestrals": "elestrals",
  "alpha clash": "alphaclash", "wixoss": "wixoss",
};
export const gameKey = (g) => { const k = String(g || "").trim().toLowerCase(); return GAME_ALIASES[k] || k.replace(/[^a-z0-9]/g, ""); };

const DEFAULT_MODE = "avg";

// ---------------------------------------------------------------- Modus

const hasStorage = () => {
  try { return typeof localStorage !== "undefined" && localStorage !== null; } catch { return false; }
};

let memoryMode = DEFAULT_MODE;
const listeners = new Set();

export function getMode() {
  let m = memoryMode;
  if (hasStorage()) {
    try { m = localStorage.getItem(config.storageKey) || m; } catch { /* privat-modus */ }
  }
  return MODES[m] ? m : DEFAULT_MODE;
}

export function setMode(mode) {
  if (!MODES[mode]) throw new Error(`Unbekannter Preismodus: ${mode}`);
  memoryMode = mode;
  if (hasStorage()) {
    try { localStorage.setItem(config.storageKey, mode); } catch { /* ignorieren */ }
  }
  listeners.forEach((fn) => { try { fn(mode); } catch (e) { console.error(e); } });
  return mode;
}

export function onModeChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------------------------------------------------------------- Auswahl

export function formatPrice(value, currency = config.currency) {
  if (value == null || !isFinite(value)) return "–";
  try {
    return new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

export function pick(prices, mode = getMode()) {
  const m = MODES[mode] ? mode : DEFAULT_MODE;
  const currency = prices?.currency || config.currency;
  const value = prices ? prices[m] ?? null : null;
  return {
    value,
    currency,
    mode: m,
    label: value == null ? "Kein Preis gefunden" : `${MODES[m].label}: ${formatPrice(value, currency)}`,
    count: prices?.sources?.length || 0,
  };
}

// ---------------------------------------------------------------- Hilfen

const num = (v) => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
  return isFinite(n) && n > 0 ? n : null;
};

const round2 = (n) => (n == null ? null : Math.round(n * 100) / 100);

async function getJson(url, opts = {}) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), config.timeoutMs) : null;
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: ctrl?.signal, ...opts });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status} bei ${url}`);
    return await res.json();
  } finally {
    if (t) clearTimeout(t);
  }
}

let usdRatePromise = null;
export async function usdToEur() {
  if (!usdRatePromise) {
    usdRatePromise = getJson("https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR")
      .then((d) => num(d?.rates?.EUR) || config.usdToEurFallback)
      .catch(() => config.usdToEurFallback);
  }
  return usdRatePromise;
}

// Eine Quelle: {source, url, currency, price?, low?, avg?, high?, note?}
// -> in EUR umrechnen
async function normalize(entries) {
  const rate = await usdToEur();
  return entries
    .filter((e) => e && !config.ignoreSources.some((s) => e.source.startsWith(s)))
    .map((e) => {
      const f = e.currency === "USD" ? rate : 1;
      const conv = (v) => round2(num(v) == null ? null : num(v) * f);
      const out = { source: e.source, url: e.url || null };
      for (const k of ["price", "low", "avg", "high"]) {
        const v = conv(e[k]);
        if (v != null) out[k] = v;
      }
      if (out.price == null) out.price = out.avg ?? out.low ?? out.high;
      const typical = out.avg ?? out.price;
      if (out.high != null && typical != null && out.high > typical * config.highOutlierFactor) {
        out.rawHigh = out.high; // Ausreißer: nur zur Info behalten
        delete out.high;
      }
      if (e.currency === "USD") out.originalCurrency = "USD";
      if (e.note) out.note = e.note;
      return out;
    })
    .filter((e) => e.price != null);
}

export function aggregate(sources, currency = config.currency) {
  if (!sources?.length) return null;
  const lows = sources.map((s) => s.low ?? s.price);
  const highs = sources.map((s) => s.high ?? s.price);
  const avgs = sources.map((s) => s.avg ?? s.price);
  return {
    currency,
    low: round2(Math.min(...lows)),
    avg: round2(avgs.reduce((a, b) => a + b, 0) / avgs.length),
    high: round2(Math.max(...highs)),
    sources,
    updatedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------- Quellen

// Magic: Scryfall (kostenlos, ohne Key, Preise 1x täglich; EUR = Cardmarket, USD = TCGplayer)
async function fromScryfall(card) {
  const base = "https://api.scryfall.com";
  let c = null;
  const set = card.setCode ? String(card.setCode).toLowerCase() : "";
  if (set && card.number) {
    c = await getJson(`${base}/cards/${encodeURIComponent(set)}/${encodeURIComponent(card.number)}`);
  }
  if (!c && card.name) {
    const q = new URLSearchParams({ fuzzy: card.name });
    if (set) q.set("set", set);
    c = await getJson(`${base}/cards/named?${q}`);
    if (!c && set) c = await getJson(`${base}/cards/named?${new URLSearchParams({ fuzzy: card.name })}`);
  }
  if (!c && card.name) {
    // z.B. deutscher Kartenname
    const q = new URLSearchParams({ q: `!"${card.name}" lang:any`, include_multilingual: "true" });
    const r = await getJson(`${base}/cards/search?${q}`);
    c = r?.data?.[0] || null;
  }
  const noPrices = (x) => !x?.prices || Object.values(x.prices).every((v) => v == null);
  if (c && noPrices(c) && c.lang && c.lang !== "en") {
    // Fremdsprachige Drucke haben bei Scryfall keine Preise -> englischen Druck nehmen
    const en =
      (await getJson(`${base}/cards/${encodeURIComponent(c.set)}/${encodeURIComponent(c.collector_number)}`)) ||
      (await getJson(`${base}/cards/named?${new URLSearchParams({ exact: c.name })}`));
    if (en) c = en;
  }
  if (!c?.prices) return [];
  const p = c.prices;
  const foil = !!card.foil;
  const eur = foil ? p.eur_foil ?? p.eur : p.eur ?? p.eur_foil;
  const usd = foil ? p.usd_foil ?? p.usd_etched ?? p.usd : p.usd ?? p.usd_foil;
  return [
    eur && { source: "Cardmarket (via Scryfall)", currency: "EUR", price: eur, url: c.purchase_uris?.cardmarket || c.scryfall_uri },
    usd && { source: "TCGplayer (via Scryfall)", currency: "USD", price: usd, url: c.purchase_uris?.tcgplayer || c.scryfall_uri },
  ].filter(Boolean);
}

// Pokémon: TCGdex (kostenlos, ohne Key; Cardmarket EUR + TCGplayer USD)
async function fromTcgdex(card) {
  const langs = ["en"];
  if (card.language && /^(de|fr|es|it|pt|ja|nl|pl|ru|ko|zh)/i.test(card.language)) {
    langs.unshift(card.language.slice(0, 2).toLowerCase());
  }
  const num = card.number ? String(card.number).split("/")[0].replace(/^0+(?=\d)/, "") : "";
  let full = null;
  for (const lang of langs) {
    const base = `https://api.tcgdex.net/v2/${lang}`;
    if (card.setCode && num) {
      full = await getJson(`${base}/sets/${encodeURIComponent(card.setCode)}/${encodeURIComponent(num)}`).catch(() => null);
    }
    if (!full && card.name) {
      const list = await getJson(`${base}/cards?${new URLSearchParams({ name: `eq:${card.name}` })}`).catch(() => null);
      if (Array.isArray(list) && list.length) {
        const strip = (s) => String(s || "").replace(/^0+(?=\d)/, "").toLowerCase();
        const hit =
          (num && list.find((x) => strip(x.localId) === strip(num) && (!card.setCode || x.id.toLowerCase().startsWith(card.setCode.toLowerCase())))) ||
          (num && list.find((x) => strip(x.localId) === strip(num))) ||
          null;
        // Ohne Nummer ist die Karte nicht eindeutig -> nehmen wir keine Zufallsversion.
        if (hit) full = await getJson(`${base}/cards/${encodeURIComponent(hit.id)}`).catch(() => null);
        else if (list.length === 1) full = await getJson(`${base}/cards/${encodeURIComponent(list[0].id)}`).catch(() => null);
      }
    }
    if (full?.pricing) break;
  }
  const pr = full?.pricing;
  if (!pr) return [];
  const out = [];
  const foil = !!card.foil;
  const cm = pr.cardmarket;
  if (cm) {
    const sfx = foil && ["avg-holo", "avg7-holo", "avg30-holo", "trend-holo", "low-holo"].some((k) => cm[k] != null) ? "-holo" : "";
    const g = (k) => cm[`${k}${sfx}`];
    out.push({
      source: `Cardmarket (via TCGdex${sfx ? ", Holo" : ""})`,
      currency: cm.unit || "EUR",
      low: g("low"),
      avg: g("avg") ?? g("avg7") ?? g("avg30") ?? g("trend"),
      high: null,
      note: g("trend") ? `Trend ${g("trend")}` : undefined,
      url: `https://www.cardmarket.com/de/Pokemon/Products/Search?searchString=${encodeURIComponent(full.name)}`,
    });
  }
  const tp = pr.tcgplayer;
  if (tp) {
    const variants = Object.entries(tp).filter(([, v]) => v && typeof v === "object");
    const preferred = foil
      ? ["holofoil", "holo", "reverse-holofoil", "reverse", "normal"]
      : ["normal", "holofoil", "holo", "reverse-holofoil", "reverse"];
    const v =
      preferred.map((k) => variants.find(([name]) => name.toLowerCase() === k)).find(Boolean) || variants[0];
    if (v) {
      const d = v[1];
      out.push({
        source: `TCGplayer (via TCGdex, ${v[0]})`,
        currency: tp.unit || "USD",
        low: d.lowPrice,
        avg: d.marketPrice ?? d.midPrice,
        high: d.highPrice,
        url: `https://www.tcgplayer.com/search/pokemon/product?q=${encodeURIComponent(full.name)}`,
      });
    }
  }
  return out;
}

// Yu-Gi-Oh!: YGOPRODeck (kostenlos, ohne Key)
async function fromYgoprodeck(card) {
  const base = "https://db.ygoprodeck.com/api/v7/cardinfo.php";
  const lang = card.language && /^(de|fr|it|pt)/i.test(card.language) ? card.language.slice(0, 2).toLowerCase() : null;
  const tryQuery = async (params) => {
    if (lang) params.language = lang;
    const r = await getJson(`${base}?${new URLSearchParams(params)}`).catch(() => null);
    return r?.data?.[0] || null;
  };
  let c = (await tryQuery({ name: card.name })) || (await tryQuery({ fname: card.name }));
  if (!c && lang) {
    // Fallback auf englische Datenbank
    const r = await getJson(`${base}?${new URLSearchParams({ fname: card.name })}`).catch(() => null);
    c = r?.data?.[0] || null;
  }
  if (!c) return [];
  const p = c.card_prices?.[0] || {};
  const url = c.ygoprodeck_url || `https://ygoprodeck.com/card/?search=${encodeURIComponent(c.name)}`;
  const out = [
    { source: "Cardmarket (via YGOPRODeck)", currency: "EUR", price: p.cardmarket_price, url },
    { source: "TCGplayer (via YGOPRODeck)", currency: "USD", price: p.tcgplayer_price, url },
    { source: "eBay (via YGOPRODeck)", currency: "USD", price: p.ebay_price, url },
    { source: "CoolStuffInc (via YGOPRODeck)", currency: "USD", price: p.coolstuffinc_price, url },
    { source: "Amazon (via YGOPRODeck)", currency: "USD", price: p.amazon_price, url },
  ];
  // Konkreter Druck (Set-Code wie "LOB-EN005") hat einen eigenen Preis
  let fullCode = String(card.setCode || "").toUpperCase();
  if (fullCode && !fullCode.includes("-") && card.number) fullCode = `${fullCode}-${String(card.number).toUpperCase()}`;
  const printing = fullCode && c.card_sets?.find((s) => s.set_code?.toUpperCase() === fullCode);
  if (printing) {
    out.push({ source: `TCGplayer Druck ${printing.set_code} (via YGOPRODeck)`, currency: "USD", price: printing.set_price, url });
  }
  return out;
}

// Weitere Spiele: tägliche Preisdateien aus Cardmarket-Preisliste + TCGCSV (TCGplayer)
const normName = (s) =>
  String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[’'`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const normNum = (s) => String(s || "").split("/")[0].trim().toUpperCase().replace(/^0+(?=\d)/, "");

const dataCache = new Map();
function loadData(file) {
  if (!dataCache.has(file)) {
    dataCache.set(file, getJson(new URL(file, config.dataBase).href).catch((e) => { dataCache.delete(file); throw e; }));
  }
  return dataCache.get(file);
}

const median = (xs) => { const a = [...xs].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

function combine(source, currency, list, url) {
  if (!list.length) return null;
  const vals = (k) => list.map((x) => x[k]).filter((v) => v != null);
  const lows = vals("low"), avgs = vals("avg"), highs = vals("high");
  const e = {
    source, currency, url,
    low: lows.length ? Math.min(...lows) : null,
    // Median statt Mittelwert: eine teure Sonderversion (z.B. Enchanted, Alt-Art) verzerrt sonst alles
    avg: avgs.length ? median(avgs) : null,
    high: highs.length ? Math.max(...highs) : null,
  };
  if (list.length > 1) e.note = `${list.length} Drucke zusammengefasst (Ø = Median)`;
  return e;
}

async function fromLocalData(card, key) {
  const index = await loadData("index.json").catch(() => null);
  const info = index?.games?.[key];
  if (!info) return [];
  const d = await loadData(info.file);
  const names = [...new Set([card.name, card.nameLocal].map(normName).filter(Boolean))];
  const pickIdx = (idx) => [...new Set(names.flatMap((n) => idx?.[n] || []))];
  // tp: [name, setName, setCode, nummer, id, [[variante, tief, mitte, hoch, markt]]]
  let tp = pickIdx(d.tpIdx).map((i) => d.tp[i]);
  // cm: [name, id, tief, ø, trend, ø7, tiefFoil, øFoil, trendFoil]
  let cm = pickIdx(d.cmIdx).map((i) => d.cm[i]);
  if (!tp.length && !cm.length) return [];

  // Auf den konkreten Druck eingrenzen, wenn möglich
  if (card.number) {
    const n = normNum(card.number);
    const byNum = tp.filter((h) => normNum(h[3]) === n);
    if (byNum.length) tp = byNum;
    // Cardmarket schreibt die Nummer teils in den Namen, z.B. "Roronoa Zoro (OP01-001)"
    const raw = String(card.number).split("/")[0].trim().toUpperCase();
    const cmNum = cm.filter((h) => { const m = /\(([^)]+)\)\s*$/.exec(h[0]); return m && (m[1].toUpperCase() === raw || normNum(m[1]) === n); });
    if (cmNum.length) cm = cmNum;
  }
  if (card.setName || card.setCode) {
    const sn = normName(card.setName), sc = String(card.setCode || "").toUpperCase();
    const bySet = tp.filter((h) => (sn && normName(h[1]) === sn) || (sc && String(h[2]).toUpperCase() === sc));
    if (bySet.length) tp = bySet;
  }
  const foil = !!card.foil;
  const z = (v) => (v ? v : null);
  const tpList = tp.map((h) => {
    const vs = h[5] || [];
    const v = (foil ? vs.find((x) => /foil|holo/i.test(x[0])) : vs.find((x) => /^normal$/i.test(x[0]))) || vs[0];
    return v && { low: z(v[1]), avg: z(v[4]) ?? z(v[2]), high: z(v[3]) };
  }).filter(Boolean);
  const cmList = cm.map((h) => {
    const [, , low, avg, trend, avg7, lowF, avgF, trendF] = h;
    return foil && (avgF || trendF || lowF)
      ? { low: z(lowF), avg: z(avgF) ?? z(trendF) }
      : { low: z(low), avg: z(avg) ?? z(avg7) ?? z(trend) };
  });
  const q = encodeURIComponent(card.name);
  return [
    combine("Cardmarket (Preisliste)", "EUR", cmList,
      cm.length === 1 ? `https://www.cardmarket.com/de/Search?searchString=${encodeURIComponent(cm[0][0])}` : `https://www.cardmarket.com/de/Search?searchString=${q}`),
    combine("TCGplayer (via TCGCSV)", "USD", tpList,
      tp.length === 1 ? `https://www.tcgplayer.com/product/${tp[0][4]}` : `https://www.tcgplayer.com/search/all/product?q=${q}`),
  ].filter(Boolean);
}

export const providers = {
  mtg: fromScryfall,
  magic: fromScryfall,
  pokemon: fromTcgdex,
  yugioh: fromYgoprodeck,
};

// ---------------------------------------------------------------- Cache

const cacheKey = (card) =>
  config.cachePrefix +
  [card.game, card.name, card.setCode, card.number, card.foil ? "foil" : "", card.language]
    .map((x) => String(x ?? "").toLowerCase())
    .join("|");

function cacheGet(card) {
  if (!hasStorage()) return undefined;
  try {
    const raw = localStorage.getItem(cacheKey(card));
    if (!raw) return undefined;
    const { t, v } = JSON.parse(raw);
    if (Date.now() - t > config.cacheHours * 3600e3) return undefined;
    return v;
  } catch { return undefined; }
}

function cacheSet(card, v) {
  if (!hasStorage()) return;
  try { localStorage.setItem(cacheKey(card), JSON.stringify({ t: Date.now(), v })); } catch { /* voll */ }
}

// ---------------------------------------------------------------- Haupt-API

export async function getPrices(card, { noCache = false } = {}) {
  if (!card?.name) return null;
  const game = gameKey(card.game);
  const provider = providers[game] || ((c) => fromLocalData(c, game));

  if (!noCache) {
    const hit = cacheGet(card);
    if (hit !== undefined) return hit;
  }
  let result = null;
  try {
    const raw = await provider(card);
    result = aggregate(await normalize(raw));
  } catch (e) {
    console.warn("[Preis] Abfrage fehlgeschlagen:", e?.message || e);
    return null; // nicht cachen
  }
  if (result) cacheSet(card, result); // "nichts gefunden" nicht merken, Datenstand kann sich ändern
  return result;
}

export async function getPrice(card, mode = getMode()) {
  const prices = (await getPrices(card)) || card?.webPrices || null;
  if (!prices) return null;
  return { ...pick(prices, mode), prices };
}

// ---------------------------------------------------------------- UI

const STYLE_ID = "preis-modeswitch-style";
const CSS = `
.preis-switch{display:inline-flex;border:1px solid #c9ccd3;border-radius:999px;padding:2px;background:#f4f5f7;font:14px system-ui,sans-serif}
.preis-switch button{border:0;background:transparent;padding:6px 12px;border-radius:999px;cursor:pointer;color:#333}
.preis-switch button[aria-pressed="true"]{background:#1f6feb;color:#fff}
.preis-switch button:focus-visible{outline:2px solid #1f6feb;outline-offset:1px}
`;

export function renderModeSwitch(containerEl, onChange) {
  if (!containerEl) throw new Error("renderModeSwitch: Container fehlt");
  if (typeof document !== "undefined" && !document.getElementById(STYLE_ID)) {
    const s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }
  const wrap = document.createElement("div");
  wrap.className = "preis-switch";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", "Angezeigter Preis");
  const buttons = {};
  for (const [key, { label }] of Object.entries(MODES)) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.dataset.mode = key;
    b.addEventListener("click", () => setMode(key));
    buttons[key] = b;
    wrap.appendChild(b);
  }
  const sync = (m) => Object.entries(buttons).forEach(([k, b]) => b.setAttribute("aria-pressed", String(k === m)));
  sync(getMode());
  const off = onModeChange((m) => { sync(m); onChange?.(m); });
  containerEl.replaceChildren(wrap);
  return { element: wrap, destroy: () => { off(); wrap.remove(); } };
}

// Komfort für Skripte ohne import
const api = { MODES, GAME_ALIASES, gameKey, config, providers, getMode, setMode, onModeChange, pick, formatPrice, aggregate, getPrices, getPrice, renderModeSwitch, usdToEur };
if (typeof window !== "undefined") window.Preis = api;
export default api;
