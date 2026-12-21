// Cardmarket-Scanner – zweite App: wie der Karten-Scanner, aber nur Pokémon, Magic, Disney Lorcana und One Piece,
// Preise ausschließlich von Cardmarket, Datenblatt mit den Cardmarket-Werten. Reines ES-Modul, kein Build-Schritt.
// Erkennung: kostenlos per Texterkennung + freie Datenbanken (Standard),
// optional Google Gemini (Gratis-Kontingent) oder Claude (kostenpflichtig).
import { recognizeFree, findCards, searchByName, warmup, preloadIndex, preloadBild, preloadKdb, idsForNames, bildReady, isNative, matchImage, cardFromId, sim, GAME_LABELS, SUPPORTED, detectLanguage, cmOffersUrl } from './erkennung.js';
import { t, setLang, getLang, detectLang, applyI18n, locale, LANGUAGES } from './i18n.js';
import { Kamera, sample, sharpness, motion } from './kamera.js';
import { warpRgba } from './kartenrand.js';
import { collKey, qtyOf, totalCount, normalize, addScan, updateItem, setQty, Kartenwechsel } from './sammlung.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : null);

const LS_SETTINGS = 'cmscan.settings';
const LS_COLL = 'cmscan.sammlung';
const LANG_KEY = { de: 'de', en: 'en', fr: 'fr', it: 'it', es: 'es', pt: 'pt', ja: 'ja', jp: 'ja', ko: 'ko', zhs: 'zh', zht: 'zh', ru: 'ru' };
const CONDITIONS = ['Mint', 'Near Mint', 'Excellent', 'Good', 'Light Played', 'Played', 'Poor'];
const COND_ABBR = { Mint: 'MT', 'Near Mint': 'NM', Excellent: 'EX', Good: 'GD', 'Light Played': 'LP', Played: 'PL', Poor: 'PO' };
const CM_SLUG = { mtg: 'Magic', pokemon: 'Pokemon', yugioh: 'YuGiOh', lorcana: 'Lorcana', onepiece: 'OnePiece', fab: 'FleshAndBlood', digimon: 'Digimon', swu: 'StarWarsUnlimited', dbs: 'DragonBallSuper', weiss: 'WeissSchwarz', vanguard: 'Vanguard', riftbound: 'Riftbound' };
// Kartenarten im Startmenü (große Kacheln); alle weiteren in der Liste darunter
const MAIN_GAMES = ['pokemon', 'mtg', 'lorcana', 'onepiece'];
const gameLabel = (g) => (g === 'auto' ? t('ob.game.auto') : GAME_LABELS[g] || g);
const cardKind = (c) => (c?.game === 'sports' ? t('game.sports') : c?.gameLabel || GAME_LABELS[c?.game] || t('game.other'));

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
let settings = Object.assign({ engine: 'free', geminiKey: '', geminiModel: 'gemini-3.8-flash', apiKey: '', model: 'claude-sonnet-5-5', maxSearch: 5, lang: null, game: 'auto', onboarded: false }, store.get(LS_SETTINGS, {}));
setLang(settings.lang || detectLang());
const saveSettings = () => store.set(LS_SETTINGS, settings);
// Gescannte Karten automatisch in die Sammlung (Standard: an)
const autoColl = () => settings.autoColl !== false;
// ältere Sammlung: doppelte Einträge einmalig zu einem Eintrag mit Anzahl zusammenlegen
{ const n = normalize(store.get(LS_COLL, [])); if (n.changed) store.set(LS_COLL, n.list); }
let current = null; // { id?, card, prices, thumb, image, candidates, ocrText }
// Kategorie merken (Pascals Vorschlag): Bei „Automatisch“ legt die erste sicher erkannte Karte das Spiel fest,
// danach wird nur noch darin gesucht. Findet die App eine Weile nichts, sucht sie wieder in allen vier Spielen.
let autoGame = null;
const scanGame = () => (settings.game && settings.game !== 'auto' ? settings.game : autoGame || 'auto');
const AUTO_RELEASE_MS = 7000;

/* ---------- Preis-Modul (Preis-Thread) mit Fallback ---------- */
const MODES = ['avg', 'high', 'low'];
const Fallback = (() => {
  const KEY = 'cmscan.preismodus'; const fns = [];
  const getMode = () => { try { return localStorage.getItem(KEY) || 'avg'; } catch { return 'avg'; } };
  const setMode = (m) => { try { localStorage.setItem(KEY, m); } catch {} fns.forEach((f) => f(m)); };
  return {
    getMode, setMode, onChange: (f) => fns.push(f),
    pick(p) { const m = getMode(); return { value: p ? p[m] ?? null : null, mode: m, currency: p?.currency || 'EUR' }; },
    fetchPrices: null,
  };
})();
let Mod = null;
try { Mod = await import('./preis.js'); } catch (e) { console.warn('preis.js nicht geladen, nutze Fallback', e); }
const Adapter = Mod && {
  getMode: Mod.getMode, setMode: Mod.setMode, onChange: Mod.onModeChange,
  pick: (p) => { const r = Mod.pick(p); return { value: r.value, currency: r.currency, mode: r.mode }; },
  fetchPrices: Mod.getPrices,
};
const P = () => Adapter || Fallback;
const modeLabel = (m) => t('mode.' + (m || P().getMode()));

// Preis-Umschalter (eigene Darstellung, damit er übersetzt wird)
const switches = [];
function renderModeSwitch(el) {
  const draw = () => { el.innerHTML = `<div role="group" aria-label="${esc(t('mode.aria'))}">${MODES.map((m) => `<button type="button" data-m="${m}" aria-pressed="${m === P().getMode()}">${esc(t('mode.' + m))}</button>`).join('')}</div>`; };
  el.addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (b) P().setMode(b.dataset.m); });
  switches.push(draw); draw();
}

/* ---------- Ansicht wechseln ---------- */
function show(view) {
  if (live.cam) stopLive();
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === view)));
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== 'view-' + view));
  if (view === 'sammlung') renderCollection();
  if (location.hash.slice(1) !== view) history.replaceState(null, '', '#' + view);
}
document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) show(b.dataset.view); });

/* ---------- Bilder ---------- */
async function loadImage(src) {
  const isFile = typeof src !== 'string';
  const url = isFile ? URL.createObjectURL(src) : src;
  try { const img = new Image(); img.src = url; await img.decode(); return img; }
  finally { if (isFile) setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
function toJpeg(img, max, q) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}

/* ---------- KI (optional) ---------- */
const aiPrompt = () => `Du bist Experte für die Sammelkartenspiele Pokémon, Magic: The Gathering, Disney Lorcana und One Piece Card Game.
Erkenne die Karte auf dem Foto so genau wie möglich und schätze den Zustand nach Cardmarket-Skala (Mint, Near Mint, Excellent, Good, Light Played, Played, Poor) anhand von Ecken, Kanten, Oberfläche, Zentrierung.${settings.game && settings.game !== 'auto' ? `\nDer Nutzer scannt Karten dieses Spiels: ${GAME_LABELS[settings.game] || settings.game}.` : ''}
Antworte in dieser Sprache: ${t('ai.lang')}. Antworte NUR mit einem JSON-Objekt:
{"erkannt":true|false,"game":"mtg|pokemon|lorcana|onepiece","gameLabel":"Name der Kartenart","name":"Kartenname wie gedruckt","nameEn":"englischer Name oder null","motiv":"1-2 Sätze, was zu sehen ist","typ":"Kartentyp","setName":"Set/Serie","setCode":"Setkürzel (Magic: Scryfall-Code klein; Pokémon: TCGdex-ID wie swsh3; Yu-Gi-Oh: Druckcode wie LOB-EN005) oder null","number":"Nummer wie gedruckt oder null","year":Zahl oder null,"rarity":"oder null","language":"Sprache","foil":true|false,"variante":"oder null","kuenstler":"oder null","condition":"Mint|Near Mint|Excellent|Good|Light Played|Played|Poor","conditionScore":0-100,"conditionNote":"kurze Begründung","confidence":0.0-1.0,"hinweis":"optional"}`;

function parseJson(text) {
  const m = text.match(/```json\s*([\s\S]*?)```/i);
  const raw = m ? m[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try { return JSON.parse(raw); } catch { throw new Error(t('err.aiJson')); }
}

async function callGemini(imageDataUrl, hint) {
  if (!settings.geminiKey) throw new Error(t('err.noGemini'));
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.geminiModel)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': settings.geminiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: imageDataUrl.split(',')[1] } }, { text: aiPrompt() + (hint ? `\nHinweis vom Nutzer: ${hint}` : '') }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 429) throw new Error(t('err.gemini429'));
    if (res.status === 400 || res.status === 403) throw new Error(t('err.geminiKey', { m: data?.error?.message || res.status }));
    throw new Error(t('err.gemini', { s: res.status, m: data?.error?.message || '' }));
  }
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  return parseJson(text);
}

async function callClaude(imageDataUrl, hint) {
  if (!settings.apiKey) throw new Error(t('err.noClaude'));
  const content = [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageDataUrl.split(',')[1] } }, { type: 'text', text: aiPrompt() + (hint ? `\nHinweis vom Nutzer: ${hint}` : '') }];
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': settings.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: settings.model, max_tokens: 2048, messages: [{ role: 'user', content }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 401 ? t('err.claude401') : t('err.claude', { s: res.status, m: data?.error?.message || '' }));
  return parseJson((data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''));
}

const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && isFinite(parseFloat(v)) ? parseFloat(v) : null));
function normPrices(p) {
  if (!p || typeof p !== 'object') return null;
  const out = { ...p, currency: p.currency || 'EUR', low: num(p.low), avg: num(p.avg), high: num(p.high), sources: Array.isArray(p.sources) ? p.sources : [], updatedAt: p.updatedAt || new Date().toISOString() };
  return out.low == null && out.avg == null && out.high == null ? null : out;
}

/* ---------- Ablauf: Scan (Foto / Bild) ---------- */
const ui = { title: $('#scanTitle'), sub: $('#scanSub'), status: $('#status'), img: $('#preview'), ph: $('#placeholder'), scan: $('#scanning'), tag: $('#priceTag'), profile: $('#profile') };
function setStatus(s, err) { ui.status.textContent = s || ''; ui.status.classList.toggle('err', !!err); }
const ocrProgress = (p, s) => setStatus(p != null ? t('rec.reading', { p: Math.round(p * 100) }) : (s === 'loading language traineddata' ? t('live.loadOcr') : t('rec.prepare')));

async function handleFile(file) {
  if (!file) return;
  if (live.cam) stopLive();
  let img;
  try { img = await loadImage(file); } catch { return setStatus(t('rec.loadErr'), true); }
  current = { t: { start: performance.now(), method: 'foto' }, card: null, prices: null, image: toJpeg(img, 1600, 0.9), thumb: toJpeg(img, 360, 0.75), candidates: [] };
  ui.img.src = current.image; ui.img.hidden = false; ui.ph.hidden = true; ui.tag.hidden = true; ui.profile.hidden = true;
  await recognize();
}

function aiHints(ai) {
  const names = [ai.nameEn, ai.name].filter(Boolean);
  const h = { names };
  if (ai.number) { const m = String(ai.number).match(/(\d+)\s*\/\s*(\d+)/); h.number = (m ? m[1] : String(ai.number)).replace(/^0+(?=\d)/, ''); if (m) h.total = m[2]; h.codes = [String(ai.number)]; }
  if (ai.setCode) { if (/^[A-Z0-9]{2,5}-[A-Z]{0,2}\d{3}$/i.test(ai.setCode)) h.ygoCode = ai.setCode.toUpperCase(); else h.setCode = String(ai.setCode).toLowerCase(); }
  return h;
}

async function recognize(hint) {
  if (!current?.image) return;
  const engine = settings.engine;
  ui.title.textContent = t('rec.running');
  ui.sub.textContent = engine === 'free' ? t('rec.subFree') : t('rec.subAi');
  ui.scan.hidden = false; setStatus(t('rec.status'));
  try {
    if (engine === 'free') {
      const img = await loadImage(current.image);
      const r = await recognizeFree(img, { game: scanGame(), onStep: (s) => setStatus(s), onProgress: ocrProgress });
      current.ocrText = r.ocrText; current.detected = r.detected; current.candidates = r.candidates;
      const best = r.candidates[0];
      if (best && best.score >= 0.55) current.card = { ...best.card, confidence: Math.min(1, best.score), condition: null };
      else current.card = null;
    } else {
      const ai = engine === 'gemini' ? await callGemini(current.image, hint) : await callClaude(current.image, hint);
      if (ai.erkannt === false) { current.card = { erkannt: false, hinweis: ai.hinweis }; }
      else {
        setStatus(t('rec.db'));
        const g = String(ai.game || '').toLowerCase();
        const cands = SUPPORTED.includes(g) ? await findCards(aiHints(ai), [g], true) : [];
        current.candidates = cands;
        const best = cands[0];
        // KI-Daten (Zustand, Motiv) behalten, Datenbankdaten (exakter Druck, Bild) bevorzugen
        current.card = best && best.score >= 0.6 ? { ...ai, ...best.card, motiv: best.card.motiv || ai.motiv, condition: ai.condition, conditionScore: ai.conditionScore, conditionNote: ai.conditionNote, confidence: ai.confidence } : { ...ai, gameLabel: ai.gameLabel || GAME_LABELS[g] || t('game.other') };
      }
    }
    if (!current.card || current.card.erkannt === false) {
      ui.title.textContent = t('rec.notSure');
      ui.sub.textContent = current.candidates?.length ? t('rec.pickBelow') : t('rec.typeName');
      setStatus(''); renderProfile(); return;
    }
    await selectCard(current.card);
  } catch (e) {
    ui.title.textContent = t('rec.failed'); ui.sub.textContent = '';
    setStatus(e.message || String(e), true); current.card = null; renderProfile();
  } finally { ui.scan.hidden = true; }
}

async function selectCard(card) {
  if ((!settings.game || settings.game === 'auto') && MAIN_GAMES.includes(card.game) && autoGame !== card.game) { autoGame = card.game; updateGameNow(); }
  const tt = current.t; if (tt && !tt.logged) { const n = performance.now(); tt.found ||= n; tt.ready = n; }
  current.card = card; current.prices = null; current.loadingPrices = true;
  current.quick = card.cm || null; // sofort: Cardmarket-Preis aus den Kartendaten
  if (autoColl() && card && card.erkannt !== false && card.name) countScan();
  renderHeading(); renderPriceTag(); renderProfile();
  setStatus(t('rec.found'));
  await loadPrices();
  setStatus('');
}

async function loadPrices(noCache) {
  const card = current.card; let prices = null;
  const fp = P().fetchPrices;
  if (typeof fp === 'function') {
    try { prices = normPrices(await fp(card, { lang: getLang() === 'de' ? 'de' : 'en', noCache: !!noCache })); } catch (e) { console.warn('preis.js', e); }
  }
  if (current?.card !== card) return; // inzwischen andere Karte
  current.prices = prices; current.loadingPrices = false;
  const tt = current.t; if (tt && !tt.logged && tt.ready) { tt.priced = performance.now(); tt.logged = true; logTiming(tt, card); }
  renderPriceTag(); renderProfile();
  if (current.id) saveCurrent(true);
}

/* ---------- Darstellung ---------- */
const fmt = (v, cur = 'EUR') => (v == null ? '–' : new Intl.NumberFormat(locale(), { style: 'currency', currency: /^[A-Z]{3}$/.test(cur) ? cur : 'EUR' }).format(v));

/* ---------- Zeitmessung je Schritt (für Tests am Handy) ---------- */
const LS_TIMES = 'cmscan.messungen';
const sec = (ms) => (ms / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' s';
function timingParts(tt) {
  if (!tt?.found) return null;
  return { total: tt.found - tt.start, details: (tt.ready || tt.found) - tt.found, price: tt.priced ? tt.priced - (tt.ready || tt.found) : null, method: tt.method };
}
function timingText(tt) {
  const p = timingParts(tt); if (!p) return '';
  return t('cm.timing', { s: sec(Math.max(0, p.total)), m: t('cm.method.' + p.method), d: sec(p.details), p: p.price == null ? '…' : sec(p.price) });
}
function logTiming(tt, card) {
  const p = timingParts(tt); if (!p) return;
  const list = store.get(LS_TIMES, []);
  list.unshift({ at: new Date().toISOString(), name: card.name, game: card.game, total: Math.round(p.total), details: Math.round(p.details), price: p.price == null ? null : Math.round(p.price), method: p.method, auto: settings.game === 'auto' });
  store.set(LS_TIMES, list.slice(0, 30)); renderTimes();
}
function renderTimes() {
  const el = $('#timesList'); if (!el) return;
  const list = store.get(LS_TIMES, []);
  el.innerHTML = list.length ? `<table class="src"><thead><tr><th>${esc(t('cm.tCard'))}</th><th class="n">${esc(t('cm.tFound'))}</th><th class="n">${esc(t('cm.tPrice'))}</th></tr></thead><tbody>${list.map((x) => `<tr><td>${esc(x.name)}<br><span class="muted small">${esc(gameLabel(x.game))} · ${esc(t('cm.method.' + x.method))}${x.auto ? ' · ' + esc(t('ob.game.auto')) : ''}</span></td><td class="n">${sec(x.total)}</td><td class="n">${x.price == null ? '–' : sec(x.details + x.price)}</td></tr>`).join('')}</tbody></table>` : `<p class="muted small">${esc(t('cm.tNone'))}</p>`;
}

function renderHeading() {
  const c = current?.card; if (!c) return;
  ui.title.textContent = c.name || t('rec.unknown');
  ui.sub.textContent = [cardKind(c), c.setName ? c.setName + (c.year ? ` (${c.year})` : '') : c.year].filter(Boolean).join(' · ');
}
// Preis fürs Preisschild: zuerst Cardmarket (schnell und vertraut), sonst alle Quellen zusammen
function tagPrice() {
  const q = current.quick, p = current.prices;
  if (p) return { ...P().pick(p), src: 'Cardmarket' };
  if (q) {
    const m = P().getMode();
    // Höchstpreis: Cardmarket kennt keinen echten Höchstpreis, dann den Wert aller Quellen nehmen, sobald geladen
    const value = m === 'high' && p?.high != null ? Math.max(p.high, q.avg ?? 0) : q[m] ?? q.avg;
    return { value, currency: 'EUR', mode: m, src: 'Cardmarket' };
  }
  return P().pick(p);
}
function renderPriceTag() {
  const name = $('#liveName');
  if (!current?.card || current.card.erkannt === false) { ui.tag.hidden = true; name.hidden = true; return; }
  const r = tagPrice();
  $('#priceValue').textContent = r.value == null ? (current.loadingPrices ? '…' : t('price.none')) : fmt(r.value, r.currency);
  $('#priceLabel').textContent = modeLabel(r.mode) + (r.src ? ' · ' + r.src : '');
  const pc = $('#priceColl'); pc.hidden = !current.id; if (current.id) pc.textContent = t('coll.inColl', { n: current.qty || 1 });
  ui.tag.hidden = false;
  name.textContent = current.card.name || ''; name.hidden = !live.cam;
}

function candidatesHtml() {
  const list = (current.candidates || []).filter((x) => x.card !== current.card).slice(0, 12);
  if (!list.length) return '';
  return `<h3>${current.card ? t('p.others') : t('p.hits')}</h3><div class="cands">${list.map((x) => `
    <button type="button" class="cand" data-i="${(current.candidates || []).indexOf(x)}">${safeUrl(x.card.image) ? `<img src="${esc(x.card.image)}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
    <b>${esc(x.card.name)}</b><span>${esc([x.card.setName, x.card.number, x.card.variante].filter(Boolean).join(' · '))}</span></button>`).join('')}</div>`;
}
const searchHtml = () => `<form class="refine" id="searchForm">
    <input id="searchName" placeholder="${esc(t('p.searchPh'))}" aria-label="${esc(t('p.searchName'))}">
    <select id="searchGame" aria-label="${esc(t('p.kind'))}"><option value="">${esc(t('p.allGames'))}</option>${SUPPORTED.map((g) => `<option value="${g}" ${g === settings.game ? 'selected' : ''}>${esc(GAME_LABELS[g])}</option>`).join('')}</select>
    <button class="btn small" type="submit">${esc(t('p.searchBtn'))}</button></form>`;

const sheetHead = () => (live.cam ? `<div class="sheet-head"><button type="button" class="back-btn" data-close-sheet>‹ ${esc(t('sheet.back'))}</button><span class="grab" aria-hidden="true"></span><button type="button" class="round dark" data-close-sheet aria-label="${esc(t('sheet.close'))}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button></div>` : '');
// Immer sichtbarer Knopf unten: zurück zur Kamera (im Vollbild) bzw. Scan neu starten (auf der Seite)
const sheetFoot = () => `<div class="sheet-foot"><button type="button" class="btn primary wide" ${live.cam ? 'data-close-sheet' : 'data-scan-again'}>📷 ${esc(t('sheet.again'))}</button></div>`;

// Sprache der Karte: erkannt oder von Hand gewählt
const CARD_LANGS = ['de', 'en', 'fr', 'it', 'es', 'pt', 'ja', 'ko', 'zh', 'ru'];
function langBlock(c, lk) {
  const sel = `<select id="cardLangSel" aria-label="${esc(t('p.cardLang'))}"><option value="">${esc(t('p.langUnknown'))}</option>${CARD_LANGS.map((l) => `<option value="${l}" ${l === lk ? 'selected' : ''}>${esc(t('lang.' + l))}</option>`).join('')}</select>`;
  const how = lk ? (c._langBy === 'hand' ? t('p.langHand') : c._langBy === 'scan' ? t('p.langScan') : t('p.langData')) : '';
  return `<div class="cardlang"><label>${esc(t('p.cardLang'))} ${sel}</label>${how ? `<span class="muted small">${esc(how)}</span>` : ''}</div>`;
}
function langNames(c) {
  const fl = c._fetchLang || c.language;
  return { de: fl === 'de' ? c.name : null, en: c.nameEn || c._enName || (fl === 'en' ? c.name : null) };
}
// Sprache setzen; bei Pokémon und Magic den Namen in dieser Sprache nachladen (so wie er auf der Karte steht)
async function setCardLang(card, lang, by) {
  if (!card) return;
  card.language = lang; card._langBy = lang ? by : null;
  if (current?.card === card) { renderHeading(); renderPriceTag(); renderProfile(); if (current.id) saveCurrent(true); }
  const id = card._hid ? card._hid.slice(card._hid.indexOf('|') + 1) : null;
  if (!lang || !id || !['pokemon', 'mtg'].includes(card.game) || !['de', 'en', 'fr', 'it', 'es', 'pt', 'ja'].includes(lang) || lang === card._fetchLang) return;
  const loc = await cardFromId(card.game, id, lang).catch(() => null);
  if (!loc || card.language !== lang || (loc.language && loc.language !== lang)) return;
  Object.assign(card, { name: loc.name, typ: loc.typ || card.typ, setName: loc.setName || card.setName, image: loc.image || card.image, _fetchLang: lang, cmId: card.cmId || loc.cmId });
  if (current?.card === card) { renderHeading(); renderPriceTag(); renderProfile(); if (current.id) saveCurrent(true); }
}
// Nach dem Bildtreffer: kurz Name und Fußzeile lesen, nur um die Sprache festzustellen
function applyDetectedLang(card, text) {
  if (!card || card._langBy === 'hand') return;
  card._langText = ((card._langText || '') + '\n' + (text || '')).slice(-4000);
  const dl = detectLanguage(card._langText, card.game, langNames(card));
  if (dl) setCardLang(card, dl.lang, 'scan');
}
// Nur für die Sprache: Name und Fußzeile kurz lesen (bis zu 4 weitere Versuche aus der Kameraschleife)
async function langRead(card) {
  const canvas = cardCanvas(); if (!canvas) { card._langAt = performance.now(); return; }
  live.busy = true; live.lastOcr = performance.now();
  card._langTries = (card._langTries || 0) + 1; card._langAt = performance.now();
  try {
    const r = await recognizeFree(canvas, { game: card.game, fast: true, sharpen: true });
    if (live.card === card) applyDetectedLang(card, r.ocrText);
  } catch (e) { console.warn('Sprache', e); }
  finally { live.busy = false; }
}
async function readLang(card) {
  await new Promise((res) => setTimeout(res, 200));
  if (live.card !== card || !live.cam || live.sheet || live.busy) return;
  const canvas = cardCanvas() || live.best?.canvas || (guideRect() && cropFrom(liveUi.video, guideRect()));
  if (!canvas) return;
  live.busy = true; live.lastOcr = performance.now();
  try {
    card._langTries = (card._langTries || 0) + 1; card._langAt = performance.now();
    const r = await recognizeFree(canvas, { game: card.game, fast: true, sharpen: true });
    if (live.card === card) applyDetectedLang(card, r.ocrText);
  } catch (e) { console.warn('Sprache', e); }
  finally { live.busy = false; }
}

function renderProfile() {
  const el = ui.profile; const c = current?.card;
  if (!current) { el.hidden = true; return; }
  const hide = live.cam && !live.sheet; // im Vollbild-Scan nur nach Tippen aufs Preisschild
  if (!c || c.erkannt === false) {
    el.innerHTML = `${sheetHead()}<p>${esc(c?.hinweis || t('p.notMatched'))}</p>${candidatesHtml()}<h3>${esc(t('p.search'))}</h3>${searchHtml()}
      ${current.ocrText ? `<details><summary>${esc(t('p.ocr'))}</summary><pre class="small">${esc(current.ocrText)}</pre></details>` : ''}${sheetFoot()}`;
    el.hidden = hide; return;
  }
  const p = current.prices; const mode = P().getMode();
  const lk = LANG_KEY[String(c.language || '').toLowerCase()];
  // Datenblatt wie auf der Cardmarket-Produktseite
  const facts = [
    [t('p.kind'), cardKind(c)], [t('cm.expansion'), c.setName ? c.setName + (c.setCode ? ` (${String(c.setCode).toUpperCase()})` : '') : ''],
    [t('p.number'), c.number], [t('p.rarity'), c.rarity], [t('p.year'), c.year],
    [t('p.variant'), [c.foil ? (c.game === 'pokemon' ? 'Holo' : t('p.foil')) : '', c.variante].filter(Boolean).join(', ')],
    [t('p.lang'), lk ? t('lang.' + lk) : c.language], [t('p.type'), c.typ], [t('p.artist'), c.kuenstler], [t('p.nameEn'), c.nameEn && c.nameEn !== c.name ? c.nameEn : ''],
    [t('cm.id'), p?.idProduct || c.cmId || ''],
  ].filter(([, v]) => v != null && v !== '' && v !== 'null');
  const conf = num(c.confidence);
  const cond = c.condition || '';
  const score = num(c.conditionScore) ?? (cond ? Math.round(100 - CONDITIONS.indexOf(cond) * 15) : 0);
  const cm = p?.cm || {};
  const cols = [['normal', t('cm.normal')], ['foil', p?.foilLabel || t('p.foil')]].filter(([k]) => cm[k]);
  const rows = [['low', t('cm.from')], ['trend', t('cm.trend')], ['avg', t('cm.avg')], ['avg30', t('cm.avg30')], ['avg7', t('cm.avg7')], ['avg1', t('cm.avg1')]]
    .filter(([f]) => cols.some(([k]) => cm[k][f] != null));
  const cmTable = rows.length ? `<table class="src cmt"><thead><tr><th></th>${cols.map(([k, l]) => `<th class="n${(k === 'foil') === !!p.useFoil ? ' on' : ''}">${esc(l)}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(([f, l]) => `<tr><td>${esc(l)}</td>${cols.map(([k]) => `<td class="n">${fmt(cm[k][f])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
  const versions = (p?.versions || []).length > 1 ? `<h3>${esc(t('cm.versions'))}</h3><p class="muted small">${esc(t('cm.versionsHint'))}</p>
    <div class="versions">${p.versions.map((v) => `<button type="button" class="ver" data-pid="${esc(v.idProduct)}" aria-pressed="${String(v.idProduct) === String(p.idProduct)}"><b>${esc(v.name)}</b><span>${esc([v.expansion, v.ref != null ? fmt(v.ref) : null].filter(Boolean).join(' · '))}</span></button>`).join('')}</div>` : '';
  // Angebotsliste genau dieser Karte, gefiltert auf die Sprache der Karte
  const cmLink = cmOffersUrl({ ...c, cmId: p?.idProduct || c.cmId }, getLang()) || safeUrl(p?.url);
  el.innerHTML = `${sheetHead()}
    <div class="phead">${safeUrl(c.image) ? `<img class="official" src="${esc(c.image)}" alt="${esc(t('p.officialImg'))}">` : ''}<div>
    <span class="kind">${esc(cardKind(c))}</span>
    <h2>${esc(c.name)}</h2>
    <p class="set">${esc([c.setName, c.year].filter(Boolean).join(' · '))}${conf != null ? ' · ' + esc(t('p.hit', { n: Math.round(conf * 100) })) : ''}</p>
    ${c.motiv ? `<p>${esc(c.motiv)}</p>` : ''}</div></div>
    <h3>${esc(t('cm.title'))}</h3>
    ${langBlock(c, lk)}
    ${p ? `<div class="prices">
      <div class="${mode === 'low' ? 'on' : ''}"><span>${esc(t('mode.low'))}</span><b>${fmt(p.low, p.currency)}</b></div>
      <div class="${mode === 'avg' ? 'on' : ''}"><span>${esc(t('mode.avg'))}</span><b>${fmt(p.avg, p.currency)}</b></div>
      <div class="${mode === 'high' ? 'on' : ''}"><span>${esc(t('mode.high'))}</span><b>${fmt(p.high, p.currency)}</b></div>
    </div>
    ${cmTable}
    <p class="muted small">${esc(t('cm.modeNote'))} ${esc(t('cm.asOf', { d: new Date(p.updatedAt).toLocaleString(locale()) }))}</p>`
    : `<p class="muted">${esc(current.loadingPrices ? t('p.loading') : t('cm.noPrice'))}</p>`}
    ${current.t?.found ? `<p class="muted small timing">⏱ ${esc(timingText(current.t))}</p>` : ''}
    <div class="actions"><a class="btn small primary" href="${esc(cmLink)}" target="_blank" rel="noopener">${esc(lk ? t('p.cmOffersLang', { l: t('lang.' + lk) }) : t('cm.open'))}</a></div>
    <p class="muted small">${esc(lk ? t('p.langNote', { l: t('lang.' + lk) }) : t('p.langNoteNone'))}</p>
    ${versions}
    <h3>${esc(t('cm.sheet'))}</h3>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <h3>${esc(t('p.cond'))}</h3>
    <div class="cond"><select id="condSel" aria-label="${esc(t('p.cond'))}">${['', ...CONDITIONS].map((x) => `<option value="${x}" ${x === cond ? 'selected' : ''}>${esc(x ? `${x} (${COND_ABBR[x]})` : t('p.condNone'))}</option>`).join('')}</select>
      <span class="meter" aria-hidden="true"><i style="width:${cond ? score : 0}%"></i></span></div>
    <p class="muted small">${esc(c.conditionNote ? t('p.condAi', { n: c.conditionNote }) : t('p.condSelf'))}</p>
    <div class="actions">
      ${current.id ? `<span class="qbar big"><button type="button" class="qb" id="qtyLess" aria-label="${esc(t('coll.less'))}">−</button><b>${esc(t('coll.qty', { n: current.qty || 1 }))}</b><button type="button" class="qb" id="qtyMore" aria-label="${esc(t('coll.more'))}">+</button></span>` : `<button class="btn primary" type="button" id="saveBtn">${esc(t('p.save'))}</button>`}
      <button class="btn" type="button" id="refreshBtn">${esc(t('p.refresh'))}</button>
      ${current.id ? `<button class="btn" type="button" id="delBtn">${esc(t('p.remove'))}</button>` : ''}
    </div>
    ${candidatesHtml()}
    <h3>${esc(t('p.wrong'))}</h3>${searchHtml()}${sheetFoot()}`;
  el.hidden = hide;
}

ui.profile.addEventListener('click', async (e) => {
  if (e.target.closest('[data-close-sheet]')) { closeSheet(); return; }
  if (e.target.closest('[data-scan-again]')) { startLive(); return; }
  const ver = e.target.closest('.ver[data-pid]');
  if (ver && current?.card) { current.card.cmPick = ver.dataset.pid; current.loadingPrices = true; await loadPrices(); return; }
  const cand = e.target.closest('.cand');
  if (cand) { const x = current.candidates[Number(cand.dataset.i)]; if (x) { const keep = current.card ? { condition: current.card.condition, conditionScore: current.card.conditionScore, conditionNote: current.card.conditionNote } : {}; await selectCard({ ...x.card, ...keep, confidence: null }); if (live.cam) live.card = current.card; ui.profile.scrollTo?.({ top: 0, behavior: 'smooth' }); if (!live.cam) ui.profile.scrollIntoView({ behavior: 'smooth' }); } return; }
  if (e.target.id === 'saveBtn' && !current.id) { saveCurrent(); renderProfile(); renderPriceTag(); }
  if (e.target.id === 'qtyMore' || e.target.id === 'qtyLess') { if (current.id) changeQty(current.id, e.target.id === 'qtyMore' ? 1 : -1); return; }
  if (e.target.id === 'refreshBtn') { current.prices = null; current.loadingPrices = true; setStatus(t('p.refreshing')); renderProfile(); await loadPrices(true); setStatus(''); }
  if (e.target.id === 'delBtn') { removeItem(current.id); current.id = null; current.qty = 0; renderProfile(); renderPriceTag(); }
});
ui.profile.addEventListener('change', (e) => {
  if (e.target.id === 'cardLangSel') { setCardLang(current.card, e.target.value || null, 'hand'); return; }
  if (e.target.id === 'condSel') { current.card.condition = e.target.value || null; current.card.conditionScore = null; renderProfile(); if (current.id) saveCurrent(true); }
});
ui.profile.addEventListener('submit', async (e) => {
  if (e.target.id !== 'searchForm') return;
  e.preventDefault();
  const name = $('#searchName').value.trim(); if (!name) return;
  setStatus(t('p.searching'));
  const r = await searchByName(name, $('#searchGame').value);
  current.candidates = r;
  if (r[0] && r[0].score >= 0.8) { await selectCard({ ...r[0].card, confidence: null }); if (live.cam) live.card = current.card; }
  else { setStatus(r.length ? t('p.pickList') : t('p.nothing')); renderProfile(); }
});

/* ---------- Sammlung ---------- */
function coll() { return store.get(LS_COLL, []); }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
// interne Hilfsfelder der Erkennung nicht mitspeichern (gesammelter Lesetext kann groß werden)
const cleanCard = (c) => { if (!c) return c; const { _langText, ...rest } = c; return rest; };
// Speichern: gleiche Karte = ein Eintrag mit Anzahl; ändert sich die Karte (anderer Druck, Sprache), wandert der Scan mit
function saveCurrent(silent) {
  const data = { card: cleanCard(current.card), prices: current.prices, thumb: current.thumb };
  const r = current.id ? updateItem(coll(), current.id, data, current.counted) : addScan(coll(), { ...data, id: newId() });
  current.id = r.id; current.qty = r.qty;
  if (live.cam && current.counted) { live.countedId = r.id; live.countedKey = collKey(current.card); }
  if (!store.set(LS_COLL, r.list) && !silent) setStatus(t('p.full'), true);
  updateBadge();
}
// Erkannte Karte zählen. Dieselbe Karte erst nach einem eindeutigen Kartenwechsel erneut
// (Bild deutlich anders als beim Zählen, z. B. Karte weggenommen). Ohne Wechsel ersetzt eine neue Erkennung
// die zuletzt gezählte (Korrektur, genauerer Druck), statt eine zweite Karte zu zählen.
function countScan() {
  if (current.id) { saveCurrent(true); return; }
  const card = current.card;
  if (live.cam && live.countedId && !wechsel.changed && !(collKey(card) !== live.countedKey && wechsel.looksDifferent(live.prev))) {
    current.id = live.countedId; current.counted = true; saveCurrent(true); return;
  }
  current.counted = true;
  saveCurrent(true);
  if (live.cam) { wechsel.arm(live.prev); navigator.vibrate?.([20, 40, 20]); }
}
function removeItem(id) { store.set(LS_COLL, coll().filter((x) => x.id !== id)); if (live.countedId === id) live.countedId = null; updateBadge(); renderCollection(); }
function changeQty(id, d) {
  const x = coll().find((i) => i.id === id); if (!x) return;
  const q = qtyOf(x) + d;
  store.set(LS_COLL, setQty(coll(), id, q));
  if (current?.id === id) { if (q <= 0) { current.id = null; current.qty = 0; if (live.countedId === id) live.countedId = null; } else current.qty = q; }
  updateBadge(); renderPriceTag(); renderProfile(); if (!$('#view-sammlung').hidden) renderCollection();
}
function updateBadge() { $('#countBadge').textContent = totalCount(coll()); }
function renderCollection() {
  const q = $('#collSearch').value.trim().toLowerCase();
  const all = coll();
  const list = all.filter((x) => !q || JSON.stringify([x.card?.name, x.card?.gameLabel, x.card?.setName]).toLowerCase().includes(q));
  const pk = P();
  const total = all.reduce((s, x) => s + (pk.pick(x.prices).value || 0) * qtyOf(x), 0);
  $('#collSum').textContent = t('coll.sum', { n: totalCount(all), m: modeLabel(), v: fmt(total) }) + (all.length !== totalCount(all) ? ' · ' + t('coll.kinds', { k: all.length }) : '');
  $('#collList').innerHTML = list.length ? list.map((x) => {
    const r = pk.pick(x.prices); const n = qtyOf(x);
    return `<div class="ci" role="button" tabindex="0" data-id="${esc(x.id)}"><span class="qimg"><img src="${/^data:image\//.test(x.thumb) ? x.thumb : ''}" alt="">${n > 1 ? `<span class="qty" aria-label="${esc(t('coll.qty', { n }))}">${n}×</span>` : ''}</span><span class="t"><b>${esc(x.card?.name)}</b><span>${esc([cardKind(x.card), x.card?.setName, x.card?.number].filter(Boolean).join(' · '))}</span><br><span class="p">${r.value == null ? '–' : fmt(r.value, r.currency)}${n > 1 && r.value != null ? ` <small>· ${esc(t('coll.each'))}</small>` : ''}</span></span>
      <span class="qbar"><button type="button" class="qb" data-q="-1" aria-label="${esc(t('coll.less'))}">−</button><b>${n}</b><button type="button" class="qb" data-q="1" aria-label="${esc(t('coll.more'))}">+</button></span></div>`;
  }).join('') : `<p class="empty">${esc(q ? t('coll.noHits') : t('coll.empty'))}</p>`;
}
$('#collSearch').addEventListener('input', renderCollection);
$('#collList').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('ci')) { e.preventDefault(); e.target.click(); } });
$('#collList').addEventListener('click', (e) => {
  const b = e.target.closest('.ci'); if (!b) return;
  const qb = e.target.closest('.qb'); if (qb) { changeQty(b.dataset.id, Number(qb.dataset.q)); return; }
  const x = coll().find((i) => i.id === b.dataset.id); if (!x) return;
  current = { id: x.id, qty: qtyOf(x), card: x.card, prices: x.prices, thumb: x.thumb, image: x.thumb, candidates: [] };
  ui.img.src = x.thumb; ui.img.hidden = false; ui.ph.hidden = true;
  show('scan'); renderHeading(); renderPriceTag(); renderProfile(); setStatus('');
});

/* ---------- Einstellungen ---------- */
function gameOptions(sel) {
  const rest = SUPPORTED.filter((g) => !MAIN_GAMES.includes(g)).sort((a, b) => gameLabel(a).localeCompare(gameLabel(b)));
  return ['auto', ...MAIN_GAMES, ...rest].map((g) => `<option value="${g}" ${g === sel ? 'selected' : ''}>${esc(gameLabel(g))}</option>`).join('');
}
function syncEngineFields() {
  const e = $('#engine').value;
  document.querySelectorAll('[data-engine]').forEach((el) => (el.hidden = el.dataset.engine !== e));
}
function fillSettings() {
  $('#langSel').innerHTML = Object.entries(LANGUAGES).map(([k, v]) => `<option value="${k}" ${k === getLang() ? 'selected' : ''}>${v}</option>`).join('');
  $('#gameSel').innerHTML = gameOptions(settings.game);
  $('#autoColl').checked = autoColl();
  $('#engine').value = settings.engine; $('#geminiKey').value = settings.geminiKey; $('#geminiModel').value = settings.geminiModel;
  $('#apiKey').value = settings.apiKey; $('#model').value = settings.model; syncEngineFields();
}
$('#engine').addEventListener('change', syncEngineFields);
$('#autoColl').addEventListener('change', (e) => { settings.autoColl = e.target.checked; saveSettings(); });
$('#langSel').addEventListener('change', (e) => { settings.lang = e.target.value; saveSettings(); relabel(); });
$('#gameSel').addEventListener('change', (e) => { settings.game = e.target.value; saveSettings(); updateGameNow(); });
function readSettings() {
  return { ...settings, engine: $('#engine').value, geminiKey: $('#geminiKey').value.trim(), geminiModel: $('#geminiModel').value.trim() || 'gemini-3.8-flash', apiKey: $('#apiKey').value.trim(), model: $('#model').value };
}
$('#settingsForm').addEventListener('submit', (e) => {
  e.preventDefault(); settings = readSettings();
  $('#settingsStatus').textContent = saveSettings() ? t('set.saved') : t('set.saveErr');
});
$('#testKey').addEventListener('click', async () => {
  const st = $('#settingsStatus'); st.classList.remove('err'); const s = readSettings();
  if (s.engine === 'free') { st.textContent = t('set.noKey'); return; }
  st.textContent = t('set.testing');
  try {
    const old = settings; settings = s;
    const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillRect(0, 0, 64, 64);
    try { s.engine === 'gemini' ? await callGemini(c.toDataURL('image/jpeg')) : await callClaude(c.toDataURL('image/jpeg')); } finally { settings = old; }
    st.textContent = t('set.keyOk');
  } catch (e) { st.textContent = e.message; st.classList.add('err'); }
});
$('#showOnboard').addEventListener('click', () => openOnboarding());
$('#timesClear').addEventListener('click', () => { store.set(LS_TIMES, []); renderTimes(); });

function updateGameNow() { const g = settings.game === 'auto' && autoGame ? t('scan.autoLocked', { g: gameLabel(autoGame) }) : gameLabel(settings.game); $('#gameNow').textContent = t('scan.gameNow', { g }); $('#liveGame').textContent = g; }
// Sprache gewechselt: alles neu beschriften
function relabel() {
  setLang(settings.lang || detectLang());
  applyI18n(); fillSettings(); updateGameNow(); switches.forEach((f) => f()); renderTimes();
  if (current?.card) { renderHeading(); renderPriceTag(); renderProfile(); }
  if (!$('#view-sammlung').hidden) renderCollection();
  if (!$('#onboard').hidden) drawOnboarding();
}

/* ---------- Startmenü ---------- */
const ob = { step: 0 };
function openOnboarding() { ob.step = 0; $('#onboard').hidden = false; document.body.classList.add('noscroll'); drawOnboarding(); }
function closeOnboarding() { $('#onboard').hidden = true; document.body.classList.remove('noscroll'); settings.onboarded = true; saveSettings(); }
function drawOnboarding() {
  const el = $('#onboard'); const n = ob.step; const m = 3;
  const dots = `<div class="ob-dots" aria-label="${esc(t('ob.step', { n: n + 1, m }))}">${[0, 1, 2].map((i) => `<i class="${i === n ? 'on' : i < n ? 'done' : ''}"></i>`).join('')}</div>`;
  let body = '';
  if (n === 0) {
    body = `<h2>${esc(t('ob.lang.title'))}</h2><p>${esc(t('ob.lang.text'))}</p>
      <div class="ob-list">${Object.entries(LANGUAGES).map(([k, v]) => `<button type="button" class="ob-opt" data-lang="${k}" aria-pressed="${k === getLang()}"><b>${v}</b></button>`).join('')}</div>`;
  } else if (n === 1) {
    const g = settings.game || 'auto';
    const rest = SUPPORTED.filter((x) => !MAIN_GAMES.includes(x)).sort((a, b) => gameLabel(a).localeCompare(gameLabel(b)));
    body = `<h2>${esc(t('ob.game.title'))}</h2><p>${esc(t('ob.game.text'))}</p>
      <button type="button" class="ob-opt wide" data-game="auto" aria-pressed="${g === 'auto'}"><b>✨ ${esc(t('ob.game.auto'))}</b><span>${esc(t('ob.game.autoSub'))}</span></button>
      <div class="ob-grid">${MAIN_GAMES.map((x) => `<button type="button" class="ob-opt" data-game="${x}" aria-pressed="${g === x}"><b>${esc(gameLabel(x))}</b></button>`).join('')}</div>
      <label class="ob-more"><span>${esc(t('ob.game.more'))}</span><select id="obMore"><option value="">–</option>${rest.map((x) => `<option value="${x}" ${g === x ? 'selected' : ''}>${esc(gameLabel(x))}</option>`).join('')}</select></label>`;
  } else {
    const cur = P().getMode();
    body = `<h2>${esc(t('ob.price.title'))}</h2><p>${esc(t('ob.price.text'))}</p>
      <div class="ob-list">${MODES.map((x) => `<button type="button" class="ob-opt" data-mode="${x}" aria-pressed="${x === cur}"><b>${esc(t('mode.' + x))}</b><span>${esc(t('ob.price.' + x))}</span></button>`).join('')}</div>`;
  }
  const nav = n < 2
    ? `<div class="ob-nav">${n ? `<button type="button" class="btn" data-ob="back">${esc(t('ob.back'))}</button>` : '<span></span>'}<button type="button" class="btn primary" data-ob="next">${esc(t('ob.next'))}</button></div>`
    : `<div class="ob-nav"><button type="button" class="btn" data-ob="back">${esc(t('ob.back'))}</button><button type="button" class="btn primary" data-ob="start">${esc(t('ob.start'))}</button></div><button type="button" class="link ob-later" data-ob="later">${esc(t('ob.later'))}</button>`;
  el.innerHTML = `<div class="ob-card">${dots}${body}${nav}</div>`;
  el.querySelector('.ob-card h2')?.setAttribute('tabindex', '-1'); el.querySelector('.ob-card h2')?.focus();
}
$('#onboard').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.lang) { settings.lang = b.dataset.lang; saveSettings(); relabel(); return; }
  if (b.dataset.game) { settings.game = b.dataset.game; saveSettings(); updateGameNow(); fillSettings(); drawOnboarding(); return; }
  if (b.dataset.mode) { P().setMode(b.dataset.mode); drawOnboarding(); return; }
  const a = b.dataset.ob;
  if (a === 'back') { ob.step = Math.max(0, ob.step - 1); drawOnboarding(); }
  if (a === 'next') { ob.step++; drawOnboarding(); }
  if (a === 'later') closeOnboarding();
  if (a === 'start') { closeOnboarding(); show('scan'); startLive(); }
});
$('#onboard').addEventListener('change', (e) => { if (e.target.id === 'obMore' && e.target.value) { settings.game = e.target.value; saveSettings(); updateGameNow(); fillSettings(); drawOnboarding(); } });

/* ---------- Live-Scan im Vollbild ---------- */
const liveUi = { video: $('#live'), guide: $('#guide'), hint: $('#liveHint'), btn: $('#liveBtn'), torch: $('#liveTorch'), shot: $('#liveShot'), zoom: $('#liveZoom'), sw: $('#liveSwitch'), game: $('#liveGame'), pick: $('#gamePick') };
const stage = $('#stage');
const wechsel = new Kartenwechsel();
const live = { countedId: null, countedKey: null, cam: null, timer: null, busy: false, lastKey: null, hits: 0, card: null, prev: null, best: null, stableSince: 0, lastOcr: 0, fails: 0, sheet: false, needsMotion: false, okAt: 0, edgeMiss: 0 };
const hint = (s) => { liveUi.hint.textContent = s; liveUi.hint.hidden = !s; };

// Rahmen-Ausschnitt in Videokoordinaten (object-fit: cover beachten)
function guideRect() {
  const v = liveUi.video; const vw = v.videoWidth, vh = v.videoHeight; if (!vw) return null;
  const sr = stage.getBoundingClientRect(), gr = liveUi.guide.getBoundingClientRect();
  const scale = Math.max(sr.width / vw, sr.height / vh);
  const ox = (vw * scale - sr.width) / 2, oy = (vh * scale - sr.height) / 2;
  let sx = (gr.left - sr.left + ox) / scale, sy = (gr.top - sr.top + oy) / scale, sw = gr.width / scale, sh = gr.height / scale;
  // etwas Rand dazu, falls die Karte nicht genau im Rahmen liegt
  const px = sw * 0.06, py = sh * 0.04; sx -= px; sy -= py; sw += 2 * px; sh += 2 * py;
  sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(vw - sx, sw); sh = Math.min(vh - sy, sh);
  return { sx, sy, sw, sh, vw, vh };
}
// Ausschnitt in voller Auflösung, mindestens ~1400 px hoch (Tesseract liest kleine Schrift sonst schlecht)
function cropFrom(src, r, minH = 1400) {
  const k = Math.min(2.5, Math.max(1, minH / r.sh));
  const c = document.createElement('canvas'); c.width = Math.round(r.sw * k); c.height = Math.round(r.sh * k);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(src, r.sx, r.sy, r.sw, r.sh, 0, 0, c.width, c.height);
  return c;
}

// Karte gerade gezogen in hoher Auflösung (für Texterkennung und Kartenbild), wenn der Bildabgleich gerade
// die vier Kartenecken gefunden hat und die Karte seitdem ruhig liegt. Sonst null.
function cardCanvas(hgt = 1300) {
  const v = liveUi.video, q = live.quad;
  if (!q || performance.now() - live.quadAt > 900 || live.quadAt < live.stableSince) return null;
  const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 2), y0 = Math.max(0, Math.floor(Math.min(...ys)) - 2);
  const x1 = Math.min(v.videoWidth, Math.ceil(Math.max(...xs)) + 2), y1 = Math.min(v.videoHeight, Math.ceil(Math.max(...ys)) + 2);
  const bw = x1 - x0, bh = y1 - y0; if (bw < 40 || bh < 40) return null;
  const k = Math.min(2, (hgt * 1.15) / bh); // Quelle etwa so groß wie das Ziel (Videobild höchstens 2× vergrößern)
  const c = document.createElement('canvas'); c.width = Math.round(bw * k); c.height = Math.round(bh * k);
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
  g.drawImage(v, x0, y0, bw, bh, 0, 0, c.width, c.height);
  const W2 = Math.round((hgt * 63) / 88);
  const im = warpRgba(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, q.map(([x, y]) => [(x - x0) * k, (y - y0) * k]), W2, hgt);
  if (!im) return null;
  const out = document.createElement('canvas'); out.width = W2; out.height = hgt;
  out.getContext('2d').putImageData(new ImageData(im.data, W2, hgt), 0, 0);
  return out;
}

async function startLive() {
  if (live.cam) return;
  if (!navigator.mediaDevices?.getUserMedia) { setStatus(t('live.noCam'), true); return; }
  const cam = new Kamera(liveUi.video);
  document.body.classList.add('live');
  liveUi.video.hidden = false; liveUi.guide.hidden = false; $('#liveTop').hidden = false; $('#liveBottom').hidden = false;
  liveUi.guide.appendChild(ui.tag); // Preisschild klebt an der Karte
  ui.img.hidden = true; ui.ph.hidden = true; ui.tag.hidden = true; ui.profile.hidden = true;
  warmup(); preloadIndex(settings.game); preloadBild(settings.game); preloadKdb(settings.game);
  try { await cam.start(); } catch (e) { stopLive(); setStatus(t('live.denied'), true); return; }
  live.cam = cam;
  wechsel.reset(); live.countedId = null; live.countedKey = null;
  Object.assign(live, { lastKey: null, hits: 0, card: null, prev: null, best: null, stableSince: performance.now(), searchSince: performance.now(), lastOcr: 0, fails: 0, sheet: false, needsMotion: false });
  current = null; renderPriceTag();
  liveControls(); liveUi.torch.setAttribute('aria-pressed', 'false');
  updateGameNow(); hint(t('live.hint'));
  try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch {}
  try { await screen.orientation?.lock?.('portrait'); } catch {}
  history.pushState({ live: 1 }, '');
  live.timer = setInterval(liveTick, 120);
}

function liveControls() {
  const cam = live.cam; if (!cam) return;
  liveUi.torch.style.visibility = cam.hasTorch ? 'visible' : 'hidden';
  liveUi.zoom.style.visibility = cam.hasZoom ? 'visible' : 'hidden';
  liveUi.zoom.firstElementChild.textContent = (cam.zoomLevel > 1 ? Math.round(cam.zoomLevel) : 1) + '×';
  cam.backCameras().then((l) => { liveUi.sw.style.visibility = l.length > 1 ? 'visible' : 'hidden'; }).catch(() => {});
}
function resetLiveResult() {
  live.hashKey = null; live.hashHits = 0;
  live.card = null; live.lastKey = null; live.hits = 0; live.fails = 0; live.needsMotion = false; live.refined = null; live.searchSince = performance.now();
  current = null; liveUi.guide.classList.remove('ok'); renderPriceTag(); hint(t('live.hint'));
}
function openGamePick() {
  live.sheet = true; // Scan pausieren
  const rest = SUPPORTED.filter((x) => !MAIN_GAMES.includes(x)).sort((a, b) => gameLabel(a).localeCompare(gameLabel(b)));
  const opt = (g) => `<button type="button" class="ob-opt" data-game="${g}" aria-pressed="${settings.game === g}"><b>${esc(gameLabel(g))}</b></button>`;
  liveUi.pick.innerHTML = `<div class="ob-card"><div class="sheet-head"><span class="grab" aria-hidden="true"></span><button type="button" class="round dark" data-pick-close aria-label="${esc(t('sheet.close'))}">✕</button></div>
    <h2>${esc(t('live.pickGame'))}</h2>${opt('auto')}<div class="ob-grid">${MAIN_GAMES.map(opt).join('')}</div>
    <label class="ob-more"><span>${esc(t('ob.game.more'))}</span><select id="pickMore"><option value="">–</option>${rest.map((x) => `<option value="${x}" ${settings.game === x ? 'selected' : ''}>${esc(gameLabel(x))}</option>`).join('')}</select></label></div>`;
  liveUi.pick.hidden = false;
}
function closeGamePick(g) {
  liveUi.pick.hidden = true; live.sheet = false; live.stableSince = performance.now();
  if (g) { autoGame = null; updateGameNow(); }
  if (g && g !== settings.game) { settings.game = g; saveSettings(); updateGameNow(); fillSettings(); preloadIndex(g); preloadBild(g); resetLiveResult(); }
}
liveUi.game.addEventListener('click', openGamePick);
liveUi.pick.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.game) closeGamePick(b.dataset.game); else if (b.hasAttribute('data-pick-close')) closeGamePick(); });
liveUi.pick.addEventListener('change', (e) => { if (e.target.id === 'pickMore' && e.target.value) closeGamePick(e.target.value); });
liveUi.zoom.addEventListener('click', async () => { await live.cam?.toggleZoom(); liveControls(); });
liveUi.sw.addEventListener('click', async () => { if (!live.cam) return; try { await live.cam.next(); liveControls(); hint(t('live.camNext')); live.prev = null; } catch (e) { hint(e.message || String(e)); } });

function stopLive(fromPop) {
  clearInterval(live.timer); live.timer = null;
  liveUi.pick.hidden = true;
  const had = !!live.cam;
  live.cam?.stop(); live.cam = null; live.sheet = false;
  document.body.classList.remove('live', 'sheet-open');
  liveUi.video.hidden = true; liveUi.guide.hidden = true; liveUi.guide.classList.remove('ok');
  $('#liveTop').hidden = true; $('#liveBottom').hidden = true; $('#liveName').hidden = true;
  stage.appendChild(ui.tag);
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  if (had && !fromPop && history.state?.live) history.back();
  // erkannte Karte auf der normalen Seite weiter zeigen
  if (current?.card) { ui.img.src = current.image; ui.img.hidden = false; ui.ph.hidden = true; renderHeading(); renderPriceTag(); renderProfile(); }
  else { ui.ph.hidden = false; ui.tag.hidden = true; ui.title.textContent = t('scan.title'); ui.sub.textContent = t('scan.sub'); }
}
window.addEventListener('popstate', () => { if (live.ignorePop) { live.ignorePop = false; return; } if (live.cam && !liveUi.pick.hidden) { closeGamePick(); history.pushState({ live: 1 }, ''); return; } if (live.cam) { if (live.sheet) closeSheet(true); else stopLive(true); } });

function liveTick() {
  const v = liveUi.video;
  if (!live.cam || live.sheet || v.readyState < 2) return;
  const r = guideRect(); if (!r) return;
  const g = sample(v, r.sx, r.sy, r.sw, r.sh);
  const sh = sharpness(g), mo = motion(g, live.prev); live.prev = g;
  const now = performance.now();
  // Kartenwechsel erkannt (Bild lange genug deutlich anders als beim Zählen): dieselbe Karte darf wieder gezählt werden
  if (!wechsel.changed && wechsel.feed(g)) { live.card = null; live.lastKey = null; live.hashKey = null; live.hashHits = 0; live.refine = null; live.searchSince = now; liveUi.guide.classList.remove('ok'); }
  if (mo > 10) { if (live.needsMotion) live.searchSince = now; live.stableSince = now; live.best = null; live.needsMotion = false; }
  // gemerkte Kategorie wieder freigeben, wenn darin länger nichts gefunden wird (andere Kartenart vor der Kamera)
  if (autoGame && !live.needsMotion && now - live.searchSince > AUTO_RELEASE_MS) { autoGame = null; live.searchSince = now; updateGameNow(); preloadBild('auto'); }
  // nur das schärfste ruhige Bild der letzten Augenblicke merken (erst kurz bevor die Texterkennung es braucht: spart Rechenzeit)
  if ((isNative() || now - live.stableSince > 600 || !bildReady(scanGame())) && (!live.best || sh > live.best.sharp * 1.05)) live.best = { sharp: sh, canvas: cropFrom(v, r), r };
  // Bildabgleich: sehr schnell, läuft öfter als die Texterkennung
  if (!live.hashBusy && !live.needsMotion && now - (live.lastHash || 0) > 220 && now - live.stableSince > 150) hashStep(r);
  if (live.busy) return;
  // Sprache noch unbekannt: bis zu 4 weitere kurze Leseversuche, solange die Karte ruhig liegt
  if (live.card?._hid && live.card.game && !live.card.language && (live.card._langTries || 0) < (isNative() ? 4 : 2) && !live.sheet && now - (live.card._langAt || 0) > 1200 && now - live.stableSince > 300) { langRead(live.card); return; }
  // Bild zuerst: Solange der Bild-Index geladen ist, bekommt der Bildabgleich 2,5 s Vorsprung.
  // Die langsame Texterkennung läuft nur, wenn das Bild nichts Sicheres findet.
  // In der Android-App liest Googles Texterkennung in Sekundenbruchteilen: Text und Bild laufen dann gleichzeitig
  // (gilt für jede neue Karte, nicht nur die erste: needsMotion = aktuelle Karte schon erkannt)
  if (!isNative() && bildReady(scanGame()) && !live.needsMotion && now - live.searchSince < 2500 && !(live.lowTexAt > live.stableSince)) return;
  const stable = now - live.stableSince;
  if (live.needsMotion) return; // Karte ist erkannt und liegt still: nichts mehr lesen (früher alle 5 s erneut, kostete Tempo und Akku)
  if (stable < 400 && now - live.lastOcr < 2500) { if (!live.card && now - live.lastOcr > 1500) hint(t('live.hold')); return; }
  // Text ist nur Ersatz: läuft der Bildabgleich, höchstens alle 1,5 s lesen, damit er genug Rechenzeit behält
  if (now - live.lastOcr < (!isNative() && bildReady(scanGame()) && !(live.lowTexAt > live.stableSince) ? 1500 : 650)) return;
  const best = live.best; live.best = null;
  if (!best) return;
  // nach zwei Fehlversuchen ein echtes Foto in voller Auflösung (wie bei „Foto“)
  if (!live.card && live.fails >= 2 && live.fails % 2 === 0 && live.cam.capture) runPhoto();
  else runOcr(cardCanvas() || best.canvas, false);
}

// Schwellen für den Bildabgleich (512 Bit): Abstand zum besten Treffer und Vorsprung vor dem nächsten anderen Namen
const HASH_SURE = { d: 110, gap: 40 }, HASH_OK = { d: 150, gap: 24 };
// schwach, aber dreimal hintereinander dieselbe Karte (Hülle mit Glanz, dunkle Karte): zählt auch
const HASH_WEAK = { d: 160, gap: 20 };
async function hashStep(r) {
  live.hashBusy = true; live.lastHash = performance.now();
  try {
    const m = await matchImage(liveUi.video, r, scanGame());
    if (!m || !live.cam || live.sheet) return;
    live.lastM = m; live.lastMAt = performance.now(); // für Text + Bild
    if (m.found && m.quad) { live.quad = m.quad; live.quadAt = live.lastMAt; } // Kartenecken für die Texterkennung
    live.lowTexAt = m.lowTex ? live.lastMAt : 0; // glatte Karte (z.B. Energie): Text sofort lesen
    const ok = m.d <= HASH_OK.d && m.gap >= HASH_OK.gap;
    const sure = m.d <= HASH_SURE.d && m.gap >= HASH_SURE.gap;
    // „Automatisch“ hat sich auf eine Kartenart festgelegt, aber vor der Kamera liegt eine Karte, die dort nicht passt:
    // nach ~2 s wieder in allen Kartenarten suchen (vorher erst nach 7 s, solange lief die langsame Texterkennung)
    if (ok) live.edgeMiss = 0;
    else if (autoGame && m.found && ++live.edgeMiss >= 8) { live.edgeMiss = 0; autoGame = null; live.searchSince = performance.now(); updateGameNow(); preloadBild('auto'); }
    const hk = m.game + '|' + m.id;
    live.hashHits = ok && hk === live.hashKey ? (live.hashHits || 0) + 1 : ok ? 1 : 0;
    const weak = m.found && m.d <= HASH_WEAK.d && m.gap >= HASH_WEAK.gap; // nur mit gefundenem Kartenrand
    live.weakHits = weak && hk === live.hashKey ? (live.weakHits || 0) + 1 : weak ? 1 : 0; live.hashKey = hk;
    if (!(sure || live.hashHits >= 2 || live.weakHits >= 3)) return;
    if (live.card?._hid === hk) { live.okAt = Date.now(); return; }
    await showFromHash(m, hk);
  } catch (e) { console.warn('Bildabgleich', e); }
  finally { live.hashBusy = false; }
}
async function showFromHash(m, hk, method = 'bild', ocrText = '') {
  navigator.vibrate?.(25);
  live.okAt = Date.now(); live.needsMotion = true; live.fails = 0; live.refine = null;
  liveUi.guide.classList.add('ok'); hint('');
  // Name sofort zeigen, Details und Preis folgen
  const quickCard = { game: m.game, gameLabel: GAME_LABELS[m.game], name: m.name, _hid: hk, _key: hk };
  live.card = quickCard;
  const r = guideRect(); const shot = cardCanvas(700) || (r ? cropFrom(liveUi.video, r, 700) : null);
  current = { t: { start: live.searchSince, method, found: performance.now() }, card: quickCard, prices: null, loadingPrices: true, image: shot ? shot.toDataURL('image/jpeg', 0.85) : '', thumb: shot ? toJpeg(shot, 360, 0.75) : '', candidates: [] };
  renderPriceTag();
  const full = await cardFromId(m.game, m.id, getLang() === 'de' ? 'de' : 'en').catch(() => null);
  if (live.card !== quickCard) return;
  const card = full ? { ...full, confidence: Math.max(0, Math.min(1, 1 - m.d / 256)), condition: null } : quickCard;
  card._hid = hk; card._key = [card.game, card.name, card.setCode, card.number].join('|');
  // Das Bild verrät die Sprache nicht: erst die Texterkennung legt sie fest
  if (full) { card._fetchLang = full.language; card.language = null; card._langBy = null; card._enName = m.name; card._langText = ''; card._langAt = performance.now(); if (ocrText) applyDetectedLang(card, ocrText); }
  live.card = card; live.lastKey = card._key;
  if (full) readLang(card);
  // andere Drucke mit gleichem Bild als Auswahl im Datenblatt
  Promise.all((m.alts || []).slice(0, 4).map((id) => cardFromId(m.game, id, getLang() === 'de' ? 'de' : 'en').catch(() => null))).then((alts) => {
    if (current?.card === card) { current.candidates = alts.filter(Boolean).map((c) => ({ card: c, score: 0.9 })); if (live.sheet) renderProfile(); }
  });
  await selectCard(card);
}

const ENERGY_WORDS = { feuer: 'Fire', fire: 'Fire', wasser: 'Water', water: 'Water', pflanze: 'Grass', pflanzen: 'Grass', grass: 'Grass', elektro: 'Lightning', lightning: 'Lightning', psycho: 'Psychic', psychic: 'Psychic', kampf: 'Fighting', fighting: 'Fighting', finsternis: 'Darkness', darkness: 'Darkness', metall: 'Metal', metal: 'Metal', fee: 'Fairy', fairy: 'Fairy' };
// Energietyp aus der Farbe der Kartenmitte (dort sitzt das große Symbol)
function energyColor(canvas) {
  const c = document.createElement('canvas'); c.width = 24; c.height = 24;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, canvas.width * 0.25, canvas.height * 0.25, canvas.width * 0.5, canvas.height * 0.4, 0, 0, 24, 24);
  const d = g.getImageData(0, 0, 24, 24).data; let r = 0, gg = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4; r /= n; gg /= n; b /= n;
  const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 2, sat = mx ? (mx - mn) / mx : 0;
  // Finsternis: dunkel, kaum Farbe. Metall: hellgrau/silbern. (vorher wurde dunkelgrau als Metall erkannt)
  if (l < 75) return 'Darkness';
  if (sat < 0.22) return l < 125 ? 'Darkness' : 'Metal';
  let h = mx === r ? ((gg - b) / (mx - mn)) % 6 : mx === gg ? (b - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4; h = (h * 60 + 360) % 360;
  if (h < 18 || h >= 340) return 'Fire';
  if (h < 42) return 'Fighting';
  if (h < 70) return 'Lightning';
  if (h < 165) return 'Grass';
  if (h < 250) return 'Water';
  if (h < 300) return 'Psychic';
  return 'Fairy';
}
const energyCache = {};
async function energyFallback(r, canvas) {
  const g = settings.game; // feste Kartenart (bei „Automatisch“ immer prüfen)
  if ((g && g !== 'auto' && g !== 'pokemon') || !/energ(ie|y)/i.test(r.ocrText || '') || r.candidates[0]?.score >= 0.9) return;
  const w = (r.ocrText.match(/(feuer|fire|wasser|water|pflanzen?|grass|elektro|lightning|psycho|psychic|kampf|fighting|finsternis|darkness|metall|metal|fee|fairy)[\s-]*energ/i) || [])[1];
  const type = w ? ENERGY_WORDS[w.toLowerCase()] : energyColor(canvas);
  // Ergebnis je Typ merken: ab der zweiten Energie dieses Typs ohne Netzabfrage
  if (!energyCache[type]) { energyCache[type] = searchByName(type + ' Energy', 'pokemon').then((c) => c.find((x) => /energ/i.test(x.card.nameEn || x.card.name)) || null).catch(() => null); energyCache[type].then((h) => { if (!h) delete energyCache[type]; }); }
  const hit = await energyCache[type];
  if (hit) r.candidates = [{ card: hit.card, score: 0.95 }, ...r.candidates];
}

async function runOcr(canvas, isPhoto) {
  live.busy = true; live.lastOcr = performance.now();
  try {
    const r = await recognizeFree(canvas, { game: scanGame(), sharpen: !isPhoto, fast: !isPhoto, onProgress: (p, s) => { if (p == null && s === 'loading language traineddata') hint(t('live.loadOcr')); } });
    if (!live.cam) return;
    if (!isPhoto && (await textPlusImage(r))) return;
    // Pokémon-Basis-Energie: auf der Karte steht oft nur „Energie“ und ein Symbol -> Typ aus Text oder Farbe
    await energyFallback(r, canvas);
    const best = r.candidates[0];
    // nur klar gelesene Namen/Codes zählen (ein ungefähr ähnlicher Name führte zu falschen Karten)
    if (!best || best.score < (isPhoto ? 0.72 : 0.82)) {
      live.fails++;
      if (live.fails % 2 === 1) live.cam.refocus(); // Autofokus neu anstoßen
      if (live.fails === 4 && !live.card) { hint(t('live.blurTip')); return; }
      if (live.card && Date.now() - live.okAt < 6000) { hint(''); return; }
      liveUi.guide.classList.remove('ok');
      hint(r.hints.names[0] ? `${t('live.reading')} „${r.hints.names[0]}“` : t('live.hint'));
      return;
    }
    const key = [best.card.game, best.card.name, best.card.setCode, best.card.number].join('|');
    if (isPhoto && live.refine) live.refine = null;
    live.hits = key === live.lastKey ? live.hits + 1 : 1; live.lastKey = key;
    // sofort bei sehr sicherem Treffer oder Foto, sonst nach zweimal gleichem Ergebnis
    if (best.score >= 0.93 || (isPhoto && best.score >= 0.8) || live.hits >= 2) {
      live.fails = 0; live.okAt = Date.now(); live.needsMotion = true;
      liveUi.guide.classList.add('ok'); hint('');
      if (!live.card || live.card._key !== key) {
        navigator.vibrate?.(25);
        live.card = { ...best.card, _key: key, confidence: Math.min(1, best.score), condition: null, _langBy: best.card.language ? 'data' : null };
        const dl = detectLanguage(r.ocrText, best.card.game, langNames(best.card));
        if (dl) { live.card.language = dl.lang; live.card._langBy = 'scan'; }
        current = { t: { start: live.searchSince, method: isPhoto ? 'foto' : 'text', found: performance.now() }, card: live.card, prices: null, image: canvas.toDataURL('image/jpeg', 0.88), thumb: toJpeg(canvas, 360, 0.75), candidates: r.candidates, ocrText: r.ocrText };
        // Nur der Name war lesbar (keine Nummer): mit einem scharfen Foto den genauen Druck nachprüfen
        live.refine = !isPhoto && !r.hints.number && !(r.hints.codes || []).length && live.cam.capture ? key : null;
        await selectCard(live.card);
        if (live.refine && live.cam && live.card?._key === key) setTimeout(() => { if (live.refine === key && live.cam && !live.sheet) runPhoto(); }, 300);
      } else if (isPhoto && live.refine) live.refine = null;
    }
  } catch (e) { if (!live.card) hint(e.message || String(e)); }
  finally { live.busy = false; }
}

// Text + Bild: Der gelesene Name (deutsch oder englisch) grenzt die Kandidaten des letzten Bildvergleichs ein.
// Passt ein Name zu einem der besten Bildtreffer, gilt die Karte sofort als erkannt (auch bei schwachem Bild).
async function textPlusImage(r) {
  const m = live.lastM && performance.now() - live.lastMAt < 2500 ? live.lastM : null;
  if (!m?.cands?.length) return false;
  const names = [...new Set([...(r.hints.names || []), ...(r.hints.namesAll || [])])].filter((n) => n && n.length >= 3).slice(0, 8);
  if (!names.length) return false;
  const ids = await idsForNames(m.game, names).catch(() => null);
  const near = m.cands.filter((c) => c.d <= 190);
  let pick = ids ? near.find((c) => ids.has(c.id)) : null;
  if (!pick) pick = near.find((c) => names.some((n) => sim(n, c.name) >= 0.82) || r.candidates.slice(0, 3).some((x) => x.card.game === m.game && sim(x.card.nameEn || x.card.name, c.name) >= 0.9));
  if (!pick || !live.cam || live.sheet) return false;
  const hk = m.game + '|' + pick.id;
  if (live.card?._hid === hk) { live.okAt = Date.now(); live.needsMotion = true; return true; }
  showFromHash({ game: m.game, id: pick.id, name: pick.name, d: pick.d, gap: 0, alts: m.cands.filter((c) => c.name === pick.name && c.id !== pick.id).slice(0, 6).map((c) => c.id) }, hk, 'textbild', r.ocrText);
  return true;
}

// Foto in voller Sensorauflösung; ohne ImageCapture das schärfste Videobild
async function runPhoto() {
  if (!live.cam || live.busy) return;
  live.busy = true; hint(t('live.photo'));
  let canvas = null;
  try {
    const img = await live.cam.photo();
    const r = guideRect();
    if (img && r) {
      const pw = img.naturalWidth, ph = img.naturalHeight;
      if ((pw > ph) === (r.vw > r.vh)) { // gleiche Ausrichtung: Rahmen übertragen, großzügig
        const fx = pw / r.vw, fy = ph / r.vh; const mx = r.sw * 0.1, my = r.sh * 0.08;
        const rr = { sx: Math.max(0, (r.sx - mx) * fx), sy: Math.max(0, (r.sy - my) * fy), sw: 0, sh: 0 };
        rr.sw = Math.min(pw - rr.sx, (r.sw + 2 * mx) * fx); rr.sh = Math.min(ph - rr.sy, (r.sh + 2 * my) * fy);
        canvas = cropFrom(img, rr, 1600);
      } else canvas = cropFrom(img, { sx: 0, sy: 0, sw: pw, sh: ph }, 1600);
    }
  } catch {}
  live.busy = false;
  if (!live.cam) return;
  if (canvas) return runOcr(canvas, true);
  const r = guideRect(); if (r) runOcr(cropFrom(liveUi.video, r, 1600), false);
}

function openSheet() {
  if (!current) return;
  live.sheet = true; document.body.classList.add('sheet-open');
  renderProfile(); ui.profile.scrollTop = 0;
  history.pushState({ live: 1, sheet: 1 }, '');
}
function closeSheet(fromPop) {
  live.sheet = false; document.body.classList.remove('sheet-open'); ui.profile.hidden = true;
  live.stableSince = performance.now(); live.prev = null;
  if (!fromPop && history.state?.sheet) { live.ignorePop = true; history.back(); }
}

liveUi.btn.addEventListener('click', () => (live.cam ? stopLive() : startLive()));
$('#liveClose').addEventListener('click', () => stopLive());
liveUi.torch.addEventListener('click', async () => { const on = await live.cam?.torch(!live.cam.torchOn); liveUi.torch.setAttribute('aria-pressed', String(!!on)); });
liveUi.shot.addEventListener('click', () => { live.lastKey = null; live.okAt = 0; runPhoto(); });
ui.tag.addEventListener('click', () => { if (live.cam) openSheet(); else ui.profile.scrollIntoView({ behavior: 'smooth' }); });
// Tippen ins Bild: dort scharfstellen
liveUi.video.addEventListener('click', (e) => {
  if (!live.cam) return;
  const v = liveUi.video, sr = stage.getBoundingClientRect();
  const scale = Math.max(sr.width / v.videoWidth, sr.height / v.videoHeight);
  const x = ((e.clientX - sr.left) + (v.videoWidth * scale - sr.width) / 2) / (v.videoWidth * scale);
  const y = ((e.clientY - sr.top) + (v.videoHeight * scale - sr.height) / 2) / (v.videoHeight * scale);
  live.cam.focusAt(Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y)));
  const ring = $('#focusRing'); ring.style.left = (e.clientX - sr.left) + 'px'; ring.style.top = (e.clientY - sr.top) + 'px';
  ring.hidden = false; ring.classList.remove('pulse'); void ring.offsetWidth; ring.classList.add('pulse'); setTimeout(() => (ring.hidden = true), 900);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && live.cam) stopLive(); });

/* ---------- Start ---------- */
['#camInput', '#fileInput'].forEach((s) => $(s).addEventListener('change', (e) => { handleFile(e.target.files[0]); e.target.value = ''; }));
stage.addEventListener('dragover', (e) => e.preventDefault());
stage.addEventListener('drop', (e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/')); if (f) handleFile(f); });

function initModes() {
  renderModeSwitch($('#modeSwitch')); renderModeSwitch($('#modeSwitch2'));
  const refresh = () => { switches.forEach((f) => f()); renderPriceTag(); if (current?.card) renderProfile(); if (!$('#view-sammlung').hidden) renderCollection(); };
  if (typeof P().onChange === 'function') P().onChange(refresh);
}
applyI18n(); fillSettings(); updateBadge(); initModes(); updateGameNow(); renderTimes();
show(['scan', 'sammlung', 'einstellungen'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'scan');
if (!settings.onboarded) openOnboarding();
// Texterkennung schon im Hintergrund laden, damit der erste Scan nicht wartet
if (settings.engine === 'free') setTimeout(() => { warmup(); preloadIndex(settings.game); preloadBild(settings.game); preloadKdb(settings.game); }, 1500);
// Testhilfe: ?debug blendet eine Karte im Live-Scan ein, ohne Texterkennung
if (/[?&]debug\b/.test(location.search)) window.kartenDebug = { async show(card, ms = 0) { const n = performance.now(); live.card = card; current = { t: ms ? { start: n - ms, method: 'bild', found: n } : null, card, prices: null, image: '', thumb: '', candidates: [] }; await selectCard(card); }, lookupKdb: (h, g) => import('./erkennung.js').then((m) => m.lookupKdb(h, g)) };
if ('serviceWorker' in navigator && location.protocol === 'https:' && !isNative()) navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
