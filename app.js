// Karten-Scanner – reines ES-Modul, kein Build-Schritt.
// Erkennung: kostenlos per Texterkennung + freie Datenbanken (Standard),
// optional Google Gemini (Gratis-Kontingent) oder Claude (kostenpflichtig).
import { recognizeFree, findCards, searchByName, GAME_LABELS, SUPPORTED } from './erkennung.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : null);

const LS_SETTINGS = 'kartenapp.settings';
const LS_COLL = 'kartenapp.sammlung';
const LANGS = { de: 'Deutsch', en: 'Englisch', fr: 'Französisch', it: 'Italienisch', es: 'Spanisch', pt: 'Portugiesisch', ja: 'Japanisch', jp: 'Japanisch', ko: 'Koreanisch', zhs: 'Chinesisch', zht: 'Chinesisch', ru: 'Russisch' };
const CONDITIONS = ['Mint', 'Near Mint', 'Excellent', 'Good', 'Light Played', 'Played', 'Poor'];
const CM_SLUG = { mtg: 'Magic', pokemon: 'Pokemon', yugioh: 'YuGiOh', lorcana: 'Lorcana', onepiece: 'OnePiece', fab: 'FleshAndBlood', digimon: 'Digimon', swu: 'StarWarsUnlimited', dbs: 'DragonBallSuper' };

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
let settings = Object.assign({ engine: 'free', geminiKey: '', geminiModel: 'gemini-3.8-flash', apiKey: '', model: 'claude-sonnet-5-5', maxSearch: 5 }, store.get(LS_SETTINGS, {}));
let current = null; // { id?, card, prices, thumb, image, candidates, ocrText }

/* ---------- Preis-Modul (Preis-Thread) mit Fallback ---------- */
const MODE_LABEL = { avg: 'Durchschnitt', high: 'Höchstpreis', low: 'Tiefstpreis' };
const Fallback = (() => {
  const KEY = 'kartenapp.preismodus'; const fns = [];
  const getMode = () => { try { return localStorage.getItem(KEY) || 'avg'; } catch { return 'avg'; } };
  const setMode = (m) => { try { localStorage.setItem(KEY, m); } catch {} fns.forEach((f) => f(m)); };
  return {
    getMode, setMode, onChange: (f) => fns.push(f),
    pick(p) { const m = getMode(); return { value: p ? p[m] ?? null : null, label: MODE_LABEL[m], currency: p?.currency || 'EUR' }; },
    renderSetting(el) {
      const draw = () => { el.innerHTML = Object.keys(MODE_LABEL).map((m) => `<button type="button" data-m="${m}" aria-pressed="${m === getMode()}">${MODE_LABEL[m]}</button>`).join(''); };
      draw(); el.addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (b) setMode(b.dataset.m); });
      fns.push(draw);
    },
    fetchPrices: null,
  };
})();
let Mod = null;
try { Mod = await import('./preis/preis.js'); } catch (e) { console.warn('preis.js nicht geladen, nutze Fallback', e); }
const Adapter = Mod && {
  getMode: Mod.getMode, setMode: Mod.setMode, onChange: Mod.onModeChange,
  pick: (p) => { const r = Mod.pick(p); return { value: r.value, currency: r.currency, label: MODE_LABEL[r.mode] || '' }; },
  renderSetting: (el) => Mod.renderModeSwitch(el),
  fetchPrices: Mod.getPrices,
};
const P = () => Adapter || Fallback;

/* ---------- Ansicht wechseln ---------- */
function show(view) {
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === view)));
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== 'view-' + view));
  if (view === 'sammlung') renderCollection();
  if (location.hash.slice(1) !== view) history.replaceState(null, '', '#' + view);
}
document.querySelector('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-view]'); if (b) show(b.dataset.view); });
document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) show(g.dataset.goto); });

/* ---------- Bilder ---------- */
async function loadImage(src) {
  const isFile = typeof src !== 'string';
  const url = isFile ? URL.createObjectURL(src) : src;
  try { const img = new Image(); img.src = url; await img.decode(); return img; }
  finally { if (isFile) setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
function toJpeg(img, max, q) {
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}

/* ---------- KI (optional) ---------- */
const AI_PROMPT = `Du bist Experte für Sammelkarten aller Art (Magic, Pokémon, Yu-Gi-Oh!, One Piece, Lorcana, Flesh and Blood, Digimon, Dragon Ball Super, Star Wars Unlimited, Sportkarten von Panini/Topps/Upper Deck, Non-Sport u.a.).
Erkenne die Karte auf dem Foto so genau wie möglich und schätze den Zustand nach Cardmarket-Skala (Mint, Near Mint, Excellent, Good, Light Played, Played, Poor) anhand von Ecken, Kanten, Oberfläche, Zentrierung.
Antworte auf Deutsch, NUR mit einem JSON-Objekt:
{"erkannt":true|false,"game":"mtg|pokemon|yugioh|lorcana|onepiece|fab|digimon|dbs|swu|sports|nonsport|<kurzname>","gameLabel":"Name der Kartenart","name":"Kartenname wie gedruckt","nameEn":"englischer Name oder null","motiv":"1-2 Sätze, was zu sehen ist","typ":"Kartentyp","setName":"Set/Serie","setCode":"Setkürzel (Magic: Scryfall-Code klein; Pokémon: TCGdex-ID wie swsh3; Yu-Gi-Oh: Druckcode wie LOB-EN005) oder null","number":"Nummer wie gedruckt oder null","year":Zahl oder null,"rarity":"oder null","language":"Sprache","foil":true|false,"variante":"oder null","kuenstler":"oder null","condition":"Mint|Near Mint|Excellent|Good|Light Played|Played|Poor","conditionScore":0-100,"conditionNote":"kurze Begründung","confidence":0.0-1.0,"hinweis":"optional"}`;

function parseJson(text) {
  const m = text.match(/```json\s*([\s\S]*?)```/i);
  const raw = m ? m[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try { return JSON.parse(raw); } catch { throw new Error('Die Antwort der KI war nicht lesbar. Bitte erneut versuchen.'); }
}

async function callGemini(imageDataUrl, hint) {
  if (!settings.geminiKey) throw new Error('Kein Gemini-Schlüssel eingetragen (Einstellungen).');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.geminiModel)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': settings.geminiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: 'image/jpeg', data: imageDataUrl.split(',')[1] } }, { text: AI_PROMPT + (hint ? `\nHinweis vom Nutzer: ${hint}` : '') }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 429) throw new Error('Gemini-Tageslimit erreicht (429). Die kostenlose Texterkennung funktioniert weiterhin.');
    if (res.status === 400 || res.status === 403) throw new Error('Gemini-Schlüssel ungültig oder Modell nicht verfügbar: ' + (data?.error?.message || res.status));
    throw new Error('Gemini-Fehler ' + res.status + ': ' + (data?.error?.message || ''));
  }
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  return parseJson(text);
}

async function callClaude(imageDataUrl, hint) {
  if (!settings.apiKey) throw new Error('Kein Claude-Schlüssel eingetragen (Einstellungen).');
  const content = [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageDataUrl.split(',')[1] } }, { type: 'text', text: AI_PROMPT + (hint ? `\nHinweis vom Nutzer: ${hint}` : '') }];
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': settings.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: settings.model, max_tokens: 2048, messages: [{ role: 'user', content }] }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 401 ? 'Claude-Schlüssel ungültig (401).' : `Claude-Fehler ${res.status}: ${data?.error?.message || ''}`);
  return parseJson((data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''));
}

const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && isFinite(parseFloat(v)) ? parseFloat(v) : null));
function normPrices(p) {
  if (!p || typeof p !== 'object') return null;
  const out = { currency: p.currency || 'EUR', low: num(p.low), avg: num(p.avg), high: num(p.high), sources: Array.isArray(p.sources) ? p.sources : [], updatedAt: p.updatedAt || new Date().toISOString() };
  return out.low == null && out.avg == null && out.high == null ? null : out;
}

/* ---------- Ablauf: Scan ---------- */
const ui = { title: $('#scanTitle'), sub: $('#scanSub'), status: $('#status'), img: $('#preview'), ph: $('#placeholder'), scan: $('#scanning'), tag: $('#priceTag'), profile: $('#profile') };
function setStatus(t, err) { ui.status.textContent = t || ''; ui.status.classList.toggle('err', !!err); }

async function handleFile(file) {
  if (!file) return;
  if (live.stream) stopLive();
  let img;
  try { img = await loadImage(file); } catch { return setStatus('Das Bild konnte nicht geladen werden.', true); }
  current = { card: null, prices: null, image: toJpeg(img, 1600, 0.9), thumb: toJpeg(img, 360, 0.75), candidates: [] };
  ui.img.src = current.image; ui.img.hidden = false; ui.ph.hidden = true; ui.tag.hidden = true; ui.profile.hidden = true;
  await recognize();
}

function aiHints(ai) {
  const names = [ai.nameEn, ai.name].filter(Boolean);
  const h = { names };
  if (ai.number) { const m = String(ai.number).match(/(\d+)\s*\/\s*(\d+)/); h.number = (m ? m[1] : String(ai.number)).replace(/^0+(?=\d)/, ''); if (m) h.total = m[2]; }
  if (ai.setCode) { if (/^[A-Z0-9]{2,5}-[A-Z]{0,2}\d{3}$/i.test(ai.setCode)) h.ygoCode = ai.setCode.toUpperCase(); else h.setCode = String(ai.setCode).toLowerCase(); }
  return h;
}

async function recognize(hint) {
  if (!current?.image) return;
  const engine = settings.engine;
  ui.title.textContent = 'Erkenne Karte …';
  ui.sub.textContent = engine === 'free' ? 'Texterkennung auf deinem Gerät, dann Abgleich mit freien Kartendatenbanken.' : 'Die KI prüft das Bild.';
  ui.scan.hidden = false; setStatus('Erkennung läuft …');
  try {
    if (engine === 'free') {
      const img = await loadImage(current.image);
      const r = await recognizeFree(img, {
        onStep: (t) => setStatus(t),
        onProgress: (p, s) => setStatus(p != null ? `Lese den Text auf der Karte … ${Math.round(p * 100)} %` : (s === 'loading language traineddata' ? 'Lade Texterkennung (nur beim ersten Mal, ca. 10 MB) …' : 'Bereite Texterkennung vor …')),
      });
      current.ocrText = r.ocrText; current.detected = r.detected; current.candidates = r.candidates;
      const best = r.candidates[0];
      if (best && best.score >= 0.55) current.card = { ...best.card, confidence: Math.min(1, best.score), condition: null };
      else current.card = null;
    } else {
      const ai = engine === 'gemini' ? await callGemini(current.image, hint) : await callClaude(current.image, hint);
      if (ai.erkannt === false) { current.card = { erkannt: false, hinweis: ai.hinweis }; }
      else {
        setStatus('Gleiche mit der Kartendatenbank ab …');
        const g = String(ai.game || '').toLowerCase();
        const cands = SUPPORTED.includes(g) ? await findCards(aiHints(ai), [g]) : [];
        current.candidates = cands;
        const best = cands[0];
        // KI-Daten (Zustand, Motiv) behalten, Datenbankdaten (exakter Druck, Bild) bevorzugen
        current.card = best && best.score >= 0.6 ? { ...ai, ...best.card, motiv: best.card.motiv || ai.motiv, condition: ai.condition, conditionScore: ai.conditionScore, conditionNote: ai.conditionNote, confidence: ai.confidence } : { ...ai, gameLabel: ai.gameLabel || GAME_LABELS[g] || 'Sammelkarte' };
      }
    }
    if (!current.card || current.card.erkannt === false) {
      ui.title.textContent = 'Karte nicht sicher erkannt';
      ui.sub.textContent = current.candidates?.length ? 'Wähle unten die richtige Karte aus oder suche nach dem Namen.' : 'Gib den Kartennamen unten ein, dann suche ich in den Datenbanken.';
      setStatus(''); renderProfile(); return;
    }
    await selectCard(current.card);
  } catch (e) {
    ui.title.textContent = 'Erkennung fehlgeschlagen'; ui.sub.textContent = '';
    setStatus(e.message || String(e), true); current.card = null; renderProfile();
  } finally { ui.scan.hidden = true; }
}

async function selectCard(card) {
  current.card = card; current.prices = null; current.loadingPrices = true;
  renderHeading(); renderPriceTag(); renderProfile();
  setStatus('Karte erkannt. Preise werden geladen …');
  await loadPrices();
  setStatus('');
}

async function loadPrices() {
  const card = current.card; let prices = null;
  const fp = P().fetchPrices;
  if (typeof fp === 'function') {
    try { prices = normPrices(await fp({ game: card.game, name: card.nameEn || card.name, nameLocal: card.name, setCode: card.setCode, setName: card.setName, number: card.number, foil: !!card.foil, language: card.language, year: card.year })); } catch (e) { console.warn('preis.js', e); }
  }
  current.prices = prices; current.loadingPrices = false;
  renderPriceTag(); renderProfile();
  if (current.id) saveCurrent(true);
}

/* ---------- Darstellung ---------- */
const fmt = (v, cur = 'EUR') => (v == null ? '–' : new Intl.NumberFormat('de-DE', { style: 'currency', currency: /^[A-Z]{3}$/.test(cur) ? cur : 'EUR' }).format(v));

function renderHeading() {
  const c = current?.card; if (!c) return;
  ui.title.textContent = c.name || 'Unbekannte Karte';
  ui.sub.textContent = [c.gameLabel, c.setName ? c.setName + (c.year ? ` (${c.year})` : '') : c.year].filter(Boolean).join(' · ');
}
function renderPriceTag() {
  if (!current?.card || current.card.erkannt === false) { ui.tag.hidden = true; return; }
  const r = P().pick(current.prices);
  $('#priceValue').textContent = r.value == null ? (current.loadingPrices ? '…' : 'kein Preis') : fmt(r.value, r.currency);
  $('#priceLabel').textContent = r.label || '';
  ui.tag.hidden = false;
}

function marketLinks(c) {
  const q = [c.nameEn || c.name, c.setName].filter(Boolean).join(' ');
  const slug = CM_SLUG[c.game];
  const links = [];
  if (slug) links.push(['Cardmarket', `https://www.cardmarket.com/de/${slug}/Products/Search?searchString=${encodeURIComponent(c.nameEn || c.name)}`]);
  links.push(['eBay (verkaufte Angebote)', `https://www.ebay.de/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_Sold=1&LH_Complete=1`]);
  if (c.link && safeUrl(c.link)) links.push([c.sourceDb || 'Kartendatenbank', c.link]);
  return links.map(([n, u]) => `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a>`).join('');
}

function candidatesHtml() {
  const list = (current.candidates || []).filter((x) => x.card !== current.card).slice(0, 12);
  if (!list.length) return '';
  return `<h3>${current.card ? 'Andere mögliche Karten' : 'Mögliche Treffer'}</h3><div class="cands">${list.map((x, i) => `
    <button type="button" class="cand" data-i="${(current.candidates || []).indexOf(x)}">${safeUrl(x.card.image) ? `<img src="${esc(x.card.image)}" alt="" loading="lazy">` : '<span class="noimg"></span>'}
    <b>${esc(x.card.name)}</b><span>${esc([x.card.setName, x.card.number].filter(Boolean).join(' · '))}</span></button>`).join('')}</div>`;
}
const searchHtml = () => `<form class="refine" id="searchForm">
    <input id="searchName" placeholder="Kartenname eingeben, z.B. Glurak oder Lightning Bolt" aria-label="Kartenname">
    <select id="searchGame" aria-label="Kartenart"><option value="">Alle Kartenarten</option>${SUPPORTED.map((g) => `<option value="${g}">${esc(GAME_LABELS[g])}</option>`).join('')}</select>
    <button class="btn small" type="submit">Suchen</button></form>`;

function renderProfile() {
  const el = ui.profile; const c = current?.card;
  if (!current) { el.hidden = true; return; }
  if (!c || c.erkannt === false) {
    el.innerHTML = `<p>${esc(c?.hinweis || 'Ich konnte die Karte nicht eindeutig zuordnen.')}</p>${candidatesHtml()}<h3>Karte suchen</h3>${searchHtml()}
      ${current.ocrText ? `<details><summary>Gelesener Text</summary><pre class="small">${esc(current.ocrText)}</pre></details>` : ''}`;
    el.hidden = false; return;
  }
  const p = current.prices; const mode = P().getMode();
  const facts = [
    ['Kartenart', c.gameLabel], ['Typ', c.typ], ['Serie / Set', c.setName ? c.setName + (c.setCode ? ` (${String(c.setCode).toUpperCase()})` : '') : ''], ['Jahr', c.year],
    ['Nummer', c.number], ['Seltenheit', c.rarity], ['Variante', [c.foil ? 'Foil' : '', c.variante].filter(Boolean).join(', ')],
    ['Sprache', LANGS[String(c.language || '').toLowerCase()] || c.language], ['Illustrator', c.kuenstler], ['Englischer Name', c.nameEn && c.nameEn !== c.name ? c.nameEn : ''],
  ].filter(([, v]) => v != null && v !== '' && v !== 'null');
  const conf = num(c.confidence);
  const cond = c.condition || '';
  const score = num(c.conditionScore) ?? (cond ? Math.round(100 - CONDITIONS.indexOf(cond) * 15) : 0);
  const srcRows = (p?.sources || []).map((s) => {
    const u = safeUrl(s.url); const name = esc(s.source || s.name || 'Quelle');
    const val = num(s.price) ?? num(s.avg) ?? num(s.low);
    return `<tr><td>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${name}</a>` : name}</td><td class="n">${fmt(val, p.currency)}</td></tr>`;
  }).join('');
  el.innerHTML = `
    <div class="phead">${safeUrl(c.image) ? `<img class="official" src="${esc(c.image)}" alt="Offizielles Kartenbild">` : ''}<div>
    <span class="kind">${esc(c.gameLabel || 'Sammelkarte')}</span>
    <h2>${esc(c.name)}</h2>
    <p class="set">${esc([c.setName, c.year].filter(Boolean).join(' · '))}${conf != null ? ` · Trefferquote ${Math.round(conf * 100)} %` : ''}${c.sourceDb ? ` · Daten: ${esc(c.sourceDb)}` : ''}</p>
    ${c.motiv ? `<p>${esc(c.motiv)}</p>` : ''}</div></div>
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <h3>Zustand</h3>
    <div class="cond"><select id="condSel" aria-label="Zustand">${['', ...CONDITIONS].map((x) => `<option value="${x}" ${x === cond ? 'selected' : ''}>${x || 'Nicht bewertet'}</option>`).join('')}</select>
      <span class="meter" aria-hidden="true"><i style="width:${cond ? score : 0}%"></i></span></div>
    <p class="muted small">${c.conditionNote ? esc(c.conditionNote) + ' (KI-Schätzung aus dem Foto)' : 'Wähle den Zustand selbst: Ecken, Kanten, Oberfläche und Zentrierung prüfen.'}</p>
    <h3>Preise im Netz</h3>
    ${p ? `<div class="prices">
      <div class="${mode === 'low' ? 'on' : ''}"><span>Tiefstpreis</span><b>${fmt(p.low, p.currency)}</b></div>
      <div class="${mode === 'avg' ? 'on' : ''}"><span>Durchschnitt</span><b>${fmt(p.avg, p.currency)}</b></div>
      <div class="${mode === 'high' ? 'on' : ''}"><span>Höchstpreis</span><b>${fmt(p.high, p.currency)}</b></div>
    </div>
    ${srcRows ? `<table class="src"><thead><tr><th>Quelle</th><th class="n">Preis</th></tr></thead><tbody>${srcRows}</tbody></table>` : ''}
    <p class="muted small">Stand ${esc(new Date(p.updatedAt).toLocaleString('de-DE'))}. Referenzpreise meist für Near Mint.</p>`
    : `<p class="muted">${current.loadingPrices ? 'Preise werden geladen …' : 'Für diese Kartenart gibt es noch keine automatische Preisquelle. Hier kannst du direkt nachsehen:'}</p>`}
    <div class="actions">${marketLinks(c)}</div>
    <div class="actions">
      <button class="btn primary" type="button" id="saveBtn">${current.id ? 'In der Sammlung gespeichert' : 'Zur Sammlung hinzufügen'}</button>
      <button class="btn" type="button" id="refreshBtn">Preise aktualisieren</button>
      ${current.id ? '<button class="btn" type="button" id="delBtn">Aus Sammlung entfernen</button>' : ''}
    </div>
    ${candidatesHtml()}
    <h3>Falsche Karte?</h3>${searchHtml()}`;
  el.hidden = false;
}

ui.profile.addEventListener('click', async (e) => {
  const cand = e.target.closest('.cand');
  if (cand) { const x = current.candidates[Number(cand.dataset.i)]; if (x) { const keep = current.card ? { condition: current.card.condition, conditionScore: current.card.conditionScore, conditionNote: current.card.conditionNote } : {}; await selectCard({ ...x.card, ...keep, confidence: null }); ui.profile.scrollIntoView({ behavior: 'smooth' }); } return; }
  if (e.target.id === 'saveBtn' && !current.id) { saveCurrent(); renderProfile(); }
  if (e.target.id === 'refreshBtn') { current.prices = null; current.loadingPrices = true; setStatus('Preise werden aktualisiert …'); renderProfile(); await loadPrices(); setStatus(''); }
  if (e.target.id === 'delBtn') { removeItem(current.id); current.id = null; renderProfile(); }
});
ui.profile.addEventListener('change', (e) => {
  if (e.target.id === 'condSel') { current.card.condition = e.target.value || null; current.card.conditionScore = null; renderProfile(); if (current.id) saveCurrent(true); }
});
ui.profile.addEventListener('submit', async (e) => {
  if (e.target.id !== 'searchForm') return;
  e.preventDefault();
  const name = $('#searchName').value.trim(); if (!name) return;
  setStatus('Suche …');
  const r = await searchByName(name, $('#searchGame').value);
  current.candidates = r;
  if (r[0] && r[0].score >= 0.8) { await selectCard({ ...r[0].card, confidence: null }); }
  else { setStatus(r.length ? 'Wähle die richtige Karte aus der Liste.' : 'Nichts gefunden. Bitte Schreibweise prüfen.'); renderProfile(); }
});

/* ---------- Sammlung ---------- */
function coll() { return store.get(LS_COLL, []); }
function saveCurrent(silent) {
  const list = coll();
  const item = { id: current.id || Date.now().toString(36), savedAt: current.savedAt || new Date().toISOString(), card: current.card, prices: current.prices, thumb: current.thumb };
  current.id = item.id; current.savedAt = item.savedAt;
  const i = list.findIndex((x) => x.id === item.id); if (i >= 0) list[i] = item; else list.unshift(item);
  if (!store.set(LS_COLL, list) && !silent) setStatus('Speicher des Browsers ist voll, Karte nicht gespeichert.', true);
  updateBadge();
}
function removeItem(id) { store.set(LS_COLL, coll().filter((x) => x.id !== id)); updateBadge(); renderCollection(); }
function updateBadge() { $('#countBadge').textContent = coll().length; }
function renderCollection() {
  const q = $('#collSearch').value.trim().toLowerCase();
  const list = coll().filter((x) => !q || JSON.stringify([x.card?.name, x.card?.gameLabel, x.card?.setName]).toLowerCase().includes(q));
  const pk = P();
  const total = coll().reduce((s, x) => s + (pk.pick(x.prices).value || 0), 0);
  $('#collSum').textContent = `${coll().length} Karten · Wert (${MODE_LABEL[pk.getMode()] || ''}): ${fmt(total)}`;
  $('#collList').innerHTML = list.length ? list.map((x) => {
    const r = pk.pick(x.prices);
    return `<button class="ci" data-id="${esc(x.id)}"><img src="${/^data:image\//.test(x.thumb) ? x.thumb : ''}" alt=""><span class="t"><b>${esc(x.card?.name)}</b><span>${esc(x.card?.gameLabel)}</span><br><span class="p">${r.value == null ? '–' : fmt(r.value, r.currency)}</span></span></button>`;
  }).join('') : `<p class="empty">${q ? 'Keine Treffer.' : 'Noch keine Karten gespeichert. Scanne eine Karte und tippe auf „Zur Sammlung hinzufügen“.'}</p>`;
}
$('#collSearch').addEventListener('input', renderCollection);
$('#collList').addEventListener('click', (e) => {
  const b = e.target.closest('.ci'); if (!b) return;
  const x = coll().find((i) => i.id === b.dataset.id); if (!x) return;
  current = { id: x.id, savedAt: x.savedAt, card: x.card, prices: x.prices, thumb: x.thumb, image: x.thumb, candidates: [] };
  ui.img.src = x.thumb; ui.img.hidden = false; ui.ph.hidden = true;
  show('scan'); renderHeading(); renderPriceTag(); renderProfile(); setStatus('');
});

/* ---------- Einstellungen ---------- */
function syncEngineFields() {
  const e = $('#engine').value;
  document.querySelectorAll('[data-engine]').forEach((el) => (el.hidden = el.dataset.engine !== e));
}
function fillSettings() {
  $('#engine').value = settings.engine; $('#geminiKey').value = settings.geminiKey; $('#geminiModel').value = settings.geminiModel;
  $('#apiKey').value = settings.apiKey; $('#model').value = settings.model; syncEngineFields();
}
$('#engine').addEventListener('change', syncEngineFields);
function readSettings() {
  return { ...settings, engine: $('#engine').value, geminiKey: $('#geminiKey').value.trim(), geminiModel: $('#geminiModel').value.trim() || 'gemini-3.8-flash', apiKey: $('#apiKey').value.trim(), model: $('#model').value };
}
$('#settingsForm').addEventListener('submit', (e) => {
  e.preventDefault(); settings = readSettings();
  $('#settingsStatus').textContent = store.set(LS_SETTINGS, settings) ? 'Gespeichert.' : 'Konnte nicht speichern (Browser-Speicher gesperrt).';
});
$('#testKey').addEventListener('click', async () => {
  const st = $('#settingsStatus'); st.classList.remove('err'); const s = readSettings();
  if (s.engine === 'free') { st.textContent = 'Die kostenlose Erkennung braucht keinen Schlüssel.'; return; }
  st.textContent = 'Teste …';
  try {
    const old = settings; settings = s;
    const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillRect(0, 0, 64, 64);
    try { s.engine === 'gemini' ? await callGemini(c.toDataURL('image/jpeg')) : await callClaude(c.toDataURL('image/jpeg')); } finally { settings = old; }
    st.textContent = 'Schlüssel funktioniert.';
  } catch (e) { st.textContent = e.message; st.classList.add('err'); }
});


/* ---------- Live-Scan mit Kamera ---------- */
const liveUi = { video: $('#live'), guide: $('#guide'), hint: $('#liveHint'), btn: $('#liveBtn'), take: $('#liveTake') };
const live = { stream: null, busy: false, timer: null, lastKey: null, hits: 0, card: null };
function liveCrop(maxH = 1100) {
  const v = liveUi.video; const vw = v.videoWidth, vh = v.videoHeight; if (!vw) return null;
  // Rahmen-Ausschnitt aus dem Video (object-fit: cover beachten)
  const sr = stage.getBoundingClientRect(), gr = liveUi.guide.getBoundingClientRect();
  const scale = Math.max(sr.width / vw, sr.height / vh);
  const ox = (vw * scale - sr.width) / 2, oy = (vh * scale - sr.height) / 2;
  const sx = (gr.left - sr.left + ox) / scale, sy = (gr.top - sr.top + oy) / scale, sw = gr.width / scale, sh = gr.height / scale;
  const k = Math.min(1.5, maxH / sh);
  const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  c.getContext('2d').drawImage(v, Math.max(0, sx), Math.max(0, sy), sw, sh, 0, 0, c.width, c.height);
  return c;
}
function liveFull() {
  const v = liveUi.video; if (!v.videoWidth) return null;
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
  c.getContext('2d').drawImage(v, 0, 0); return c;
}
async function startLive() {
  if (!navigator.mediaDevices?.getUserMedia) { setStatus('Diese Ansicht erlaubt keinen Kamerazugriff. Bitte „Foto“ nutzen.', true); return; }
  try {
    live.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (e) { setStatus('Kamera nicht freigegeben. Bitte den Kamerazugriff im Browser erlauben.', true); return; }
  liveUi.video.srcObject = live.stream; liveUi.video.hidden = false; liveUi.guide.hidden = false;
  ui.img.hidden = true; ui.ph.hidden = true; ui.tag.hidden = true;
  liveUi.btn.textContent = 'Live-Scan beenden'; liveUi.take.hidden = false;
  live.lastKey = null; live.hits = 0; live.card = null; current = null; ui.profile.hidden = true;
  ui.title.textContent = 'Live-Scan'; ui.sub.textContent = 'Karte gerade in den Rahmen halten, gut beleuchtet, ohne Spiegelung.';
  setStatus('Lade Texterkennung …');
  live.timer = setInterval(liveTick, 600);
}
function stopLive() {
  clearInterval(live.timer); live.timer = null;
  live.stream?.getTracks().forEach((t) => t.stop()); live.stream = null;
  liveUi.video.hidden = true; liveUi.guide.hidden = true; liveUi.guide.classList.remove('ok');
  liveUi.btn.textContent = 'Live-Scan starten'; liveUi.take.hidden = true;
}
async function liveTick() {
  if (live.busy || !live.stream || liveUi.video.readyState < 2) return;
  live.busy = true;
  try {
    live.n = (live.n || 0) + 1;
    // abwechselnd Rahmen-Ausschnitt und ganzes Bild lesen (falls die Karte nicht genau im Rahmen liegt)
    const crop = live.n % 2 ? liveCrop() : liveFull(); if (!crop) return;
    const r = await recognizeFree(crop, { onProgress: (p, s) => { if (p == null && s === 'loading language traineddata') setStatus('Lade Texterkennung (nur beim ersten Mal, ca. 10 MB) …'); } });
    if (!live.stream) return;
    const best = r.candidates[0];
    if (!best || best.score < 0.75) { if (live.card && Date.now() - (live.okAt || 0) < 6000) return; liveUi.guide.classList.remove('ok'); liveUi.hint.textContent = r.hints.names[0] ? `Lese … „${r.hints.names[0]}“` : 'Karte in den Rahmen halten'; if (!live.card) setStatus('Suche Karte …'); return; }
    const key = [best.card.game, best.card.name, best.card.setCode, best.card.number].join('|');
    live.hits = key === live.lastKey ? live.hits + 1 : 1; live.lastKey = key;
    // Sofort übernehmen bei sehr sicherem Treffer, sonst nach zweimal gleichem Ergebnis
    if (best.score >= 1 || live.hits >= 2) {
      liveUi.guide.classList.add('ok'); liveUi.hint.textContent = 'Erkannt'; live.okAt = Date.now();
      if (!live.card || live.card._key !== key) {
        live.card = { ...best.card, _key: key, confidence: Math.min(1, best.score), condition: null };
        current = { card: live.card, prices: null, image: crop.toDataURL('image/jpeg', 0.88), thumb: toJpeg(crop, 360, 0.75), candidates: r.candidates, ocrText: r.ocrText };
        await selectCard(live.card);
      }
    }
  } catch (e) { setStatus(e.message || String(e), true); }
  finally { live.busy = false; }
}
liveUi.btn.addEventListener('click', () => (live.stream ? stopLive() : startLive()));
liveUi.take.addEventListener('click', () => {
  if (!live.card) { setStatus('Noch keine Karte erkannt. Halte sie ruhig in den Rahmen oder nutze „Foto“.'); return; }
  const shot = current?.image; stopLive();
  if (shot) { ui.img.src = shot; ui.img.hidden = false; }
  renderPriceTag(); ui.profile.scrollIntoView({ behavior: 'smooth' });
});
document.addEventListener('visibilitychange', () => { if (document.hidden && live.stream) stopLive(); });

/* ---------- Start ---------- */
['#camInput', '#fileInput'].forEach((s) => $(s).addEventListener('change', (e) => { handleFile(e.target.files[0]); e.target.value = ''; }));
const stage = $('#stage');
stage.addEventListener('dragover', (e) => e.preventDefault());
stage.addEventListener('drop', (e) => { e.preventDefault(); const f = [...(e.dataTransfer?.files || [])].find((f) => f.type.startsWith('image/')); if (f) handleFile(f); });

function initModes() {
  const pk = P();
  pk.renderSetting($('#modeSwitch')); pk.renderSetting($('#modeSwitch2'));
  const refresh = () => { renderPriceTag(); if (current?.card) renderProfile(); if (!$('#view-sammlung').hidden) renderCollection(); };
  if (typeof pk.onChange === 'function') pk.onChange(refresh);
}
fillSettings(); updateBadge(); initModes();
show(['scan', 'sammlung', 'einstellungen'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'scan');
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
