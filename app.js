// Karten-Scanner – erste Version. Reines ES-Modul, kein Build-Schritt.
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : null);

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';
const LS_SETTINGS = 'kartenapp.settings';
const LS_COLL = 'kartenapp.sammlung';
const PRICE_GAMES = ['mtg', 'pokemon', 'yugioh']; // Preise kommen aus preis.js

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
let settings = Object.assign({ apiKey: '', model: 'claude-sonnet-5-5', maxSearch: 5 }, store.get(LS_SETTINGS, {}));
let current = null; // { id?, card, prices, thumb, image, saved }

/* ---------- Preis-Modul (aus dem Preis-Thread) mit Fallback ---------- */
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
async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode(); return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
function toJpeg(img, max, q) {
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}

/* ---------- Claude-Aufruf ---------- */
const SYSTEM = `Du bist Experte für Sammelkarten aller Art: Trading Card Games (Magic: The Gathering, Pokémon, Yu-Gi-Oh!, One Piece, Disney Lorcana, Flesh and Blood, Digimon, Dragon Ball Super, Star Wars Unlimited, Weiß Schwarz, Union Arena u.a.), Sportkarten (Fußball, Basketball, Baseball, American Football, Eishockey, Formel 1; Panini, Topps, Upper Deck u.a.), Non-Sport-Karten und Sammelbilder.
Aufgabe: Erkenne die Karte auf dem Foto so genau wie möglich (exakter Druck: Set/Serie, Nummer, Sprache, Variante, Foil/Holo/Parallel). Nutze die Websuche, um die Identifikation zu bestätigen, und gib Set-Erscheinungsjahr korrekt an.
Schätze den Zustand anhand des Fotos nach Cardmarket-Skala (Mint, Near Mint, Excellent, Good, Light Played, Played, Poor) und begründe kurz (Ecken, Kanten, Oberfläche, Zentrierung). Sag ehrlich, wenn das Foto dafür nicht reicht.
Antworte auf Deutsch. Gib am Ende GENAU EINEN Codeblock \`\`\`json ... \`\`\` mit diesem Objekt aus, ohne Kommentare:
{"erkannt":true|false,"game":"mtg|pokemon|yugioh|onepiece|lorcana|fab|digimon|dbs|swu|sports|nonsport|<kurzname>","gameLabel":"Name der Kartenart, z.B. Magic: The Gathering","name":"Kartenname wie gedruckt","nameEn":"englischer Name falls anders, sonst null","motiv":"1-2 Sätze: was ist auf der Karte zu sehen","typ":"Kartentyp/Kategorie, z.B. Kreatur, Pokémon-Basis, Rookie Card","setName":"Set/Serie","setCode":"Setkürzel oder null (Magic: Scryfall-Setcode klein, z.B. 2xm; Pokémon: TCGdex-Set-ID, z.B. swsh3 oder sv03.5; Yu-Gi-Oh!: voller Druckcode, z.B. LOB-EN005)","number":"Kartennummer wie gedruckt, z.B. 019/189 oder 146, oder null","year":Jahr als Zahl oder null,"rarity":"Seltenheit oder null","language":"Sprache der Karte","foil":true|false,"variante":"z.B. Holo, Reverse Holo, 1. Edition, Parallel /99, sonst null","kuenstler":"Illustrator oder null","condition":"Mint|Near Mint|Excellent|Good|Light Played|Played|Poor","conditionScore":0-100,"conditionNote":"kurze Begründung","confidence":0.0-1.0,"alternativen":["andere mögliche Drucke"],"prices":null oder {"currency":"EUR","low":Zahl|null,"avg":Zahl|null,"high":Zahl|null,"sources":[{"source":"z.B. Cardmarket","url":"https://...","price":Zahl|null,"low":Zahl|null,"avg":Zahl|null,"high":Zahl|null}]},"hinweis":"optionaler kurzer Hinweis an den Nutzer"}
PREISE: Wenn die Karte Magic, Pokémon oder Yu-Gi-Oh! ist, suche KEINE Preise und setze "prices": null (die App holt diese Preise selbst). Bei allen anderen Kartenarten suche aktuelle Marktpreise (bevorzugt Cardmarket, dann TCGplayer, eBay verkaufte Angebote, PSA/130point für Sportkarten) für den erkannten Druck in ungegradetem Zustand und rechne in Euro um. low = günstigstes seriöses Angebot/Verkauf, avg = typischer Durchschnitts-/Trendpreis, high = höchster seriöser Preis. Erfinde keine Preise: unbekannt = null.
Wenn auf dem Foto keine Sammelkarte ist: "erkannt": false und kurzer "hinweis".`;

const PRICE_SYSTEM = `Du recherchierst aktuelle Marktpreise für Sammelkarten. Suche im Netz (bevorzugt Cardmarket, TCGplayer, eBay verkaufte Angebote) nach dem genannten Druck in ungegradetem Zustand, rechne in Euro um und erfinde nichts. Antworte mit GENAU EINEM Codeblock \`\`\`json {"currency":"EUR","low":Zahl|null,"avg":Zahl|null,"high":Zahl|null,"sources":[{"source":"...","url":"https://...","price":Zahl|null,"low":Zahl|null,"avg":Zahl|null,"high":Zahl|null}]} \`\`\``;

async function callClaude({ system, content, maxSearch }) {
  if (!settings.apiKey) throw new Error('Kein API-Schlüssel eingetragen. Bitte in den Einstellungen hinterlegen.');
  const messages = [{ role: 'user', content }];
  const tools = maxSearch > 0 ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: maxSearch, user_location: { type: 'approximate', country: 'DE', timezone: 'Europe/Berlin' } }] : undefined;
  const collected = [];
  for (let round = 0; round < 4; round++) {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': settings.apiKey,
        'anthropic-version': API_VERSION,
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: settings.model, max_tokens: 4096, system, messages, ...(tools ? { tools } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || res.statusText;
      if (res.status === 401) throw new Error('API-Schlüssel ungültig (401). Bitte in den Einstellungen prüfen.');
      if (res.status === 429) throw new Error('Zu viele Anfragen (429). Bitte kurz warten und erneut versuchen.');
      throw new Error(`Claude-Fehler ${res.status}: ${msg}`);
    }
    collected.push(...(data.content || []));
    if (data.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: data.content }); continue; }
    break;
  }
  const text = collected.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const cites = [];
  collected.forEach((b) => (b.citations || []).forEach((c) => { if (safeUrl(c.url) && !cites.some((x) => x.url === c.url)) cites.push({ url: c.url, title: c.title }); }));
  return { text, cites };
}

function parseJson(text) {
  const m = text.match(/```json\s*([\s\S]*?)```/i);
  let raw = m ? m[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try { return JSON.parse(raw); } catch { throw new Error('Die Antwort der Erkennung war nicht lesbar. Bitte erneut versuchen.'); }
}
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && isFinite(parseFloat(v)) ? parseFloat(v) : null));
function normPrices(p) {
  if (!p || typeof p !== 'object') return null;
  const out = { currency: p.currency || 'EUR', low: num(p.low), avg: num(p.avg), high: num(p.high), sources: Array.isArray(p.sources) ? p.sources : [], updatedAt: p.updatedAt || new Date().toISOString() };
  if (out.low == null && out.avg == null && out.high == null) return null;
  return out;
}

/* ---------- Ablauf: Scan ---------- */
const ui = { title: $('#scanTitle'), sub: $('#scanSub'), status: $('#status'), img: $('#preview'), ph: $('#placeholder'), scan: $('#scanning'), tag: $('#priceTag'), profile: $('#profile') };
function setStatus(t, err) { ui.status.textContent = t || ''; ui.status.classList.toggle('err', !!err); }

async function handleFile(file, hint) {
  if (!file) return;
  let img;
  try { img = await loadImage(file); } catch { return setStatus('Das Bild konnte nicht geladen werden.', true); }
  const image = toJpeg(img, 1400, 0.86);
  const thumb = toJpeg(img, 360, 0.75);
  current = { card: null, prices: null, image, thumb, saved: false };
  ui.img.src = image; ui.img.hidden = false; ui.ph.hidden = true; ui.tag.hidden = true; ui.profile.hidden = true;
  await recognize(hint);
}

async function recognize(hint) {
  if (!current?.image) return;
  ui.title.textContent = 'Erkenne Karte …'; ui.sub.textContent = 'Claude prüft das Bild und sucht im Netz nach dem passenden Druck.';
  ui.scan.hidden = false; setStatus('Erkennung läuft, das dauert meist 15 bis 40 Sekunden.');
  try {
    const content = [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: current.image.split(',')[1] } },
      { type: 'text', text: 'Bitte erkenne diese Sammelkarte und erstelle das Kartenprofil.' + (hint ? ` Hinweis vom Nutzer: ${hint}` : '') },
    ];
    const { text, cites } = await callClaude({ system: SYSTEM, content, maxSearch: Number(settings.maxSearch) || 5 });
    const card = parseJson(text);
    card.cites = cites;
    current.card = card;
    if (card.erkannt === false) {
      ui.title.textContent = 'Keine Sammelkarte erkannt';
      ui.sub.textContent = card.hinweis || 'Bitte ein schärferes Foto der Vorderseite versuchen.';
      setStatus(''); renderProfile(); return;
    }
    renderHeading(); renderProfile();
    setStatus('Karte erkannt. Preise werden geladen …');
    await loadPrices(card.prices);
    setStatus('');
  } catch (e) {
    ui.title.textContent = 'Erkennung fehlgeschlagen'; ui.sub.textContent = '';
    setStatus(e.message || String(e), true);
  } finally { ui.scan.hidden = true; }
}

async function loadPrices(webPrices) {
  const card = current.card; let prices = null;
  const mod = P();
  if (mod && typeof mod.fetchPrices === 'function') {
    try { prices = normPrices(await mod.fetchPrices({ game: card.game, name: card.nameEn || card.name, nameLocal: card.name, setCode: card.setCode, setName: card.setName, number: card.number, foil: !!card.foil, language: card.language, year: card.year })); } catch (e) { console.warn('preis.js', e); }
  }
  if (!prices) prices = normPrices(webPrices);
  if (!prices && PRICE_GAMES.includes(card.game)) {
    setStatus('Preisquelle nicht erreichbar, suche Preise im Netz …');
    try {
      const desc = `${card.gameLabel}: ${card.name}${card.nameEn ? ` (${card.nameEn})` : ''}, Set ${card.setName || '?'}${card.setCode ? ` [${card.setCode}]` : ''}, Nr. ${card.number || '?'}, ${card.language || ''}${card.foil ? ', Foil' : ''}${card.variante ? ', ' + card.variante : ''}`;
      const { text } = await callClaude({ system: PRICE_SYSTEM, content: [{ type: 'text', text: 'Aktuelle Preise für: ' + desc }], maxSearch: 3 });
      prices = normPrices(parseJson(text));
    } catch (e) { console.warn(e); }
  }
  current.prices = prices;
  renderPriceTag(); renderProfile();
  if (current.id) saveCurrent(true);
}

/* ---------- Darstellung ---------- */
const fmt = (v, cur = 'EUR') => (v == null ? '–' : new Intl.NumberFormat('de-DE', { style: 'currency', currency: /^[A-Z]{3}$/.test(cur) ? cur : 'EUR' }).format(v));

function renderHeading() {
  const c = current?.card; if (!c) return;
  ui.title.textContent = c.name || 'Unbekannte Karte';
  const bits = [c.gameLabel, c.setName ? c.setName + (c.year ? ` (${c.year})` : '') : c.year].filter(Boolean);
  ui.sub.textContent = bits.join(' · ');
}
function renderPriceTag() {
  if (!current?.card || current.card.erkannt === false) { ui.tag.hidden = true; return; }
  const r = P().pick(current.prices);
  $('#priceValue').textContent = r.value == null ? 'kein Preis' : fmt(r.value, r.currency);
  $('#priceLabel').textContent = r.label || '';
  ui.tag.hidden = false;
}

function renderProfile() {
  const c = current?.card; const el = ui.profile;
  if (!c) { el.hidden = true; return; }
  if (c.erkannt === false) {
    el.innerHTML = `<p>${esc(c.hinweis || 'Auf dem Bild wurde keine Sammelkarte gefunden.')}</p>${refineHtml()}`;
    el.hidden = false; return;
  }
  const p = current.prices; const mode = P().getMode();
  const facts = [
    ['Kartenart', c.gameLabel], ['Typ', c.typ], ['Serie / Set', c.setName + (c.setCode ? ` (${c.setCode})` : '')], ['Jahr', c.year],
    ['Nummer', c.number], ['Seltenheit', c.rarity], ['Variante', [c.foil ? 'Foil' : '', c.variante].filter(Boolean).join(', ')],
    ['Sprache', c.language], ['Illustrator', c.kuenstler], ['Englischer Name', c.nameEn && c.nameEn !== c.name ? c.nameEn : ''],
  ].filter(([, v]) => v != null && v !== '' && v !== 'null');
  const conf = num(c.confidence);
  const score = Math.max(0, Math.min(100, num(c.conditionScore) ?? 0));
  const srcRows = (p?.sources || []).map((s) => {
    const u = safeUrl(s.url); const name = esc(s.source || s.name || 'Quelle');
    const val = num(s.price) ?? num(s.avg) ?? num(s.low);
    return `<tr><td>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${name}</a>` : name}</td><td class="n">${fmt(val, p.currency)}</td></tr>`;
  }).join('');
  const cites = (c.cites || []).slice(0, 6).map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || x.url)}</a></li>`).join('');
  el.innerHTML = `
    <span class="kind">${esc(c.gameLabel || 'Sammelkarte')}</span>
    <h2>${esc(c.name)}</h2>
    <p class="set">${esc([c.setName, c.year].filter(Boolean).join(' · '))}${conf != null ? ` · Erkennungssicherheit ${Math.round(conf * 100)} %` : ''}</p>
    ${c.motiv ? `<p>${esc(c.motiv)}</p>` : ''}
    <dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <h3>Zustand (Schätzung aus dem Foto)</h3>
    <div class="cond"><span class="grade">${esc(c.condition || '–')}</span><span class="meter" aria-hidden="true"><i style="width:${score}%"></i></span></div>
    ${c.conditionNote ? `<p class="muted">${esc(c.conditionNote)}</p>` : ''}
    <h3>Preise im Netz</h3>
    ${p ? `<div class="prices">
      <div class="${mode === 'low' ? 'on' : ''}"><span>Tiefstpreis</span><b>${fmt(p.low, p.currency)}</b></div>
      <div class="${mode === 'avg' ? 'on' : ''}"><span>Durchschnitt</span><b>${fmt(p.avg, p.currency)}</b></div>
      <div class="${mode === 'high' ? 'on' : ''}"><span>Höchstpreis</span><b>${fmt(p.high, p.currency)}</b></div>
    </div>
    ${srcRows ? `<table class="src"><thead><tr><th>Quelle</th><th class="n">Preis</th></tr></thead><tbody>${srcRows}</tbody></table>` : ''}
    <p class="muted small">Stand ${esc(new Date(p.updatedAt).toLocaleString('de-DE'))}. Preise gelten meist für ungegradete Karten in gutem Zustand.</p>`
    : `<p class="muted">${ui.scan.hidden ? 'Für diese Karte wurden keine verlässlichen Preise gefunden.' : 'Preise werden geladen …'}</p>`}
    ${c.alternativen?.length ? `<h3>Andere mögliche Drucke</h3><ul>${c.alternativen.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
    ${c.hinweis ? `<p class="muted">${esc(c.hinweis)}</p>` : ''}
    ${cites ? `<details><summary>Quellen der Erkennung</summary><ul class="small">${cites}</ul></details>` : ''}
    <div class="actions">
      <button class="btn primary" type="button" id="saveBtn">${current.id ? 'In der Sammlung gespeichert' : 'Zur Sammlung hinzufügen'}</button>
      <button class="btn" type="button" id="refreshBtn">Preise aktualisieren</button>
      ${current.id ? '<button class="btn" type="button" id="delBtn">Aus Sammlung entfernen</button>' : ''}
    </div>
    ${refineHtml()}`;
  el.hidden = false;
}
const refineHtml = () => `<form class="refine" id="refineForm"><input id="refineHint" placeholder="Falsch erkannt? Hinweis, z.B. „deutsche Version, Set Neo Genesis“" aria-label="Hinweis für die Erkennung"><button class="btn small" type="submit">Neu erkennen</button></form>`;

ui.profile.addEventListener('click', async (e) => {
  if (e.target.id === 'saveBtn' && !current.id) { saveCurrent(); renderProfile(); }
  if (e.target.id === 'refreshBtn') { setStatus('Preise werden aktualisiert …'); current.prices = null; renderProfile(); await loadPrices(null); setStatus(''); }
  if (e.target.id === 'delBtn') { removeItem(current.id); current.id = null; renderProfile(); }
});
ui.profile.addEventListener('submit', (e) => { if (e.target.id === 'refineForm') { e.preventDefault(); recognize($('#refineHint').value.trim()); } });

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
  current = { id: x.id, savedAt: x.savedAt, card: x.card, prices: x.prices, thumb: x.thumb, image: x.thumb };
  ui.img.src = x.thumb; ui.img.hidden = false; ui.ph.hidden = true;
  show('scan'); renderHeading(); renderPriceTag(); renderProfile(); setStatus('');
});

/* ---------- Einstellungen ---------- */
function fillSettings() { $('#apiKey').value = settings.apiKey; $('#model').value = settings.model; $('#maxSearch').value = settings.maxSearch; $('#keyHint').hidden = !!settings.apiKey; }
$('#settingsForm').addEventListener('submit', (e) => {
  e.preventDefault();
  settings = { apiKey: $('#apiKey').value.trim(), model: $('#model').value, maxSearch: Math.max(1, Math.min(10, Number($('#maxSearch').value) || 5)) };
  $('#settingsStatus').textContent = store.set(LS_SETTINGS, settings) ? 'Gespeichert.' : 'Konnte nicht speichern (Browser-Speicher gesperrt).';
  $('#keyHint').hidden = !!settings.apiKey;
});
$('#testKey').addEventListener('click', async () => {
  const st = $('#settingsStatus'); st.classList.remove('err');
  settings.apiKey = $('#apiKey').value.trim(); settings.model = $('#model').value;
  st.textContent = 'Teste …';
  try { await callClaude({ system: 'Antworte nur mit OK.', content: [{ type: 'text', text: 'Test' }], maxSearch: 0 }); st.textContent = 'Schlüssel funktioniert.'; }
  catch (e) { st.textContent = e.message; st.classList.add('err'); }
});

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
