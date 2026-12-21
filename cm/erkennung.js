// erkennung.js (Cardmarket-Scanner) – nur Pokémon, Magic, Disney Lorcana und One Piece.
// Kopie der Erkennung der Haupt-App; zusätzlich werden die Cardmarket-Kennungen der Karte mitgeliefert (cmId, cmUrl, cmData).
// erkennung.js – kostenlose Kartenerkennung ohne KI.
// 1) Texterkennung (OCR) direkt im Browser mit Tesseract.js (läuft auf dem Gerät, keine Kosten).
// 2) Kartenart aus typischen Begriffen und Nummernformaten bestimmen.
// 3) Treffer in freien Kartendatenbanken suchen: Scryfall (Magic), TCGdex (Pokémon),
//    YGOPRODeck (Yu-Gi-Oh!), Lorcast (Disney Lorcana).
// Später in der nativen App (Capacitor) kann ocr() durch ML Kit ersetzt werden, der Rest bleibt gleich.

import { t } from './i18n.js';
import { decodeIndex, regionOf } from './bildhash.js';
import { prepareFrame, scanIndex } from './bildscan.js';

const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';
// Tägliche Preisdateien (tools/preise-sync.mjs) dienen auch als Kartenliste für Spiele ohne freie Karten-API
const DATA_BASE = 'https://raw.githubusercontent.com/turbodragune-sketch/karten-app/preisdaten/';

export const GAME_LABELS = {
  mtg: 'Magic: The Gathering', pokemon: 'Pokémon', yugioh: 'Yu-Gi-Oh!', lorcana: 'Disney Lorcana',
  onepiece: 'One Piece Card Game', fab: 'Flesh and Blood', digimon: 'Digimon Card Game', swu: 'Star Wars: Unlimited',
  dbs: 'Dragon Ball Super', sports: 'Sportkarte', other: 'Sammelkarte',
  weiss: 'Weiß Schwarz', riftbound: 'Riftbound', dbsfw: 'Dragon Ball Super Fusion World', vanguard: 'Cardfight!! Vanguard',
  fow: 'Force of Will', gundam: 'Gundam Card Game', unionarena: 'Union Arena', sorcery: 'Sorcery: Contested Realm',
  grandarchive: 'Grand Archive', shadowverse: 'Shadowverse Evolve', metazoo: 'MetaZoo', pokemonjp: 'Pokémon (Japan)',
  fftcg: 'Final Fantasy TCG', cyberpunk: 'Cyberpunk TCG', battlespirits: 'Battle Spirits Saga', swdestiny: 'Star Wars Destiny',
  wow: 'World of Warcraft TCG', mlp: 'My Little Pony CCG', dragoborne: 'Dragoborne', spoils: 'The Spoils',
  hololive: 'hololive OFFICIAL CARD GAME', naruto: 'Naruto Card Game', godzilla: 'Godzilla Card Game', cookierun: 'CookieRun Braverse',
  palworld: 'Palworld Card Game', elestrals: 'Elestrals', alphaclash: 'Alpha Clash', wixoss: 'WIXOSS',
};
// Spiele, die nur über die täglichen Preisdateien gesucht werden (Name, Set, Nummer, Bild von TCGplayer)
export const DATA_GAMES = ['onepiece'];
// Die vier Spiele dieser App
export const GAMES4 = ['pokemon', 'mtg', 'lorcana', 'onepiece'];

/* ---------------- OCR ---------------- */
let workerP = null;
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error(t('err.ocrLoad'))); document.head.appendChild(s); });
}
// Zweiter, schlanker Leser nur für Ziffern/Codes der Fußzeile: läuft parallel zum ersten
let worker2P = null;
async function getWorker2() {
  if (!worker2P) {
    worker2P = (async () => {
      if (!window.Tesseract) await loadScript(TESS_URL);
      const w = await window.Tesseract.createWorker('eng', 1);
      await w.setParameters({ tessedit_pageseg_mode: '11' }); // verstreuter Text
      return w;
    })();
    worker2P.catch(() => { worker2P = null; });
  }
  return worker2P;
}
async function getWorker(onProgress) {
  if (!workerP) {
    workerP = (async () => {
      if (!window.Tesseract) await loadScript(TESS_URL);
      return window.Tesseract.createWorker(['eng', 'deu'], 1, {
        logger: (m) => { if (m.status === 'recognizing text') onProgress?.(m.progress); else onProgress?.(null, m.status); },
      });
    })();
    workerP.catch(() => { workerP = null; });
  }
  return workerP;
}

// Graustufen + Kontrast, lange Kante ~1800px: verbessert die Texterkennung deutlich.
function prepare(img, sharpen, maxEdge = 1800) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = Math.min(2, maxEdge / Math.max(iw, ih));
  const c = document.createElement('canvas');
  c.width = Math.round(iw * s); c.height = Math.round(ih * s);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height); const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    let v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    v = Math.max(0, Math.min(255, (v - 128) * 1.35 + 128));
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  if (sharpen) { // Unschärfemaske für Kamerabilder: Buchstabenkanten werden klarer
    const w = c.width, h = c.height, src = new Uint8ClampedArray(p.length / 4);
    for (let i = 0, j = 0; j < src.length; i += 4, j++) src[j] = p[i];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const j = y * w + x;
      const v = 5 * src[j] - src[j - 1] - src[j + 1] - src[j - w] - src[j + w];
      const o = j * 4; p[o] = p[o + 1] = p[o + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
  }
  g.putImageData(d, 0, 0);
  return c;
}

/* ---------------- Native App (Android, Capacitor): Googles Texterkennung ML Kit ---------------- */
// Läuft auf dem Gerät, kostenlos, liest einen Kartennamen in Sekundenbruchteilen. Im Browser nicht verfügbar -> Tesseract.
export const isNative = () => !!window.Capacitor?.isNativePlatform?.();
function nativeCall(plugin, method, opts) {
  const C = window.Capacitor; const P = C?.Plugins?.[plugin];
  if (P && typeof P[method] === 'function') return P[method](opts);
  if (typeof C?.nativePromise === 'function') return C.nativePromise(plugin, method, opts);
  return Promise.reject(new Error('Plugin fehlt: ' + plugin));
}
let nativeOk = null; // null = unbekannt, false = nicht nutzbar
async function ocrNative(img) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const k = Math.min(1, 1600 / Math.max(iw, ih));
  const c = document.createElement('canvas'); c.width = Math.round(iw * k); c.height = Math.round(ih * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const data = c.toDataURL('image/jpeg', 0.9).split(',')[1];
  const f = await nativeCall('Filesystem', 'writeFile', { path: 'kartenscan.jpg', data, directory: 'CACHE' });
  const r = await nativeCall('TextRecognition', 'processImage', { path: f.uri });
  const lines = [];
  for (const b of r?.blocks || []) for (const l of b.lines || []) {
    const bb = l.boundingBox || {}; const tx = String(l.text || '').replace(/\s+/g, ' ').trim();
    if (tx) lines.push({ text: tx, conf: 90, x: bb.left || 0, y: bb.top || 0, w: (bb.right || 0) - (bb.left || 0), h: (bb.bottom || 0) - (bb.top || 0) });
  }
  lines.sort((a, b) => a.y - b.y || a.x - b.x);
  const bottomText = lines.filter((l) => l.y > c.height * 0.78).map((l) => l.text).join('\n');
  return { text: lines.map((l) => l.text).join('\n') || r?.text || '', bottomText, lines, width: c.width, height: c.height, engine: 'mlkit' };
}
async function tryNative(img) {
  if (!isNative() || nativeOk === false) return null;
  try { const o = await ocrNative(img); nativeOk = true; return o; }
  catch (e) { console.warn('ML Kit nicht nutzbar, nehme Tesseract', e); if (nativeOk === null) nativeOk = false; return null; }
}

export async function ocr(img, onProgress, sharpen) {
  const nat = await tryNative(img); if (nat) return nat;
  const worker = await getWorker(onProgress);
  await worker.setParameters({ tessedit_pageseg_mode: '3' });
  const canvas = prepare(img, sharpen);
  const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
  // Zweiter Durchgang: unterer Rand vergrößert (Kartennummer, Setkürzel, Illustrator sind dort winzig gedruckt)
  let bottomText = '';
  try {
    const hb = Math.round(canvas.height * 0.13);
    const c2 = document.createElement('canvas'); c2.width = canvas.width * 2; c2.height = hb * 2;
    c2.getContext('2d').drawImage(canvas, 0, canvas.height - hb, canvas.width, hb, 0, 0, c2.width, c2.height);
    bottomText = (await worker.recognize(c2)).data.text || '';
  } catch {}
  const lines = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    const t = (l.text || '').replace(/\s+/g, ' ').trim();
    if (t) lines.push({ text: t, conf: l.confidence ?? 0, x: l.bbox.x0, y: l.bbox.y0, h: l.bbox.y1 - l.bbox.y0, w: l.bbox.x1 - l.bbox.x0 });
  }
  recycleOcr();
  const text = (data.text || lines.map((l) => l.text).join('\n')) + '\n' + bottomText;
  return { text, bottomText, lines, width: canvas.width, height: canvas.height };
}
// Schnell für den Live-Scan: nur Namenszeile oben und Fußzeile unten lesen (Name, Nummer, Setcode).
// Der Regeltext in der Mitte kostet die meiste Zeit und wird für die Suche kaum gebraucht.
// Beide Streifen laufen gleichzeitig in zwei Lesern.
export async function ocrFast(img, onProgress, sharpen) {
  const nat = await tryNative(img); if (nat) return nat;
  const [w1, w2] = await Promise.all([getWorker(onProgress), getWorker2()]);
  await w1.setParameters({ tessedit_pageseg_mode: '6' });
  const canvas = prepare(img, sharpen, 1300);
  const read = async (w, a, b, k) => {
    const y0 = Math.round(canvas.height * a), hh = Math.round(canvas.height * (b - a));
    const c = document.createElement('canvas'); c.width = Math.round(canvas.width * k); c.height = Math.round(hh * k);
    c.getContext('2d').drawImage(canvas, 0, y0, canvas.width, hh, 0, 0, c.width, c.height);
    const { data } = await w.recognize(c, {}, { text: true, blocks: true });
    const lines = [];
    for (const bl of data.blocks || []) for (const p of bl.paragraphs || []) for (const l of p.lines || []) {
      const tx = (l.text || '').replace(/\s+/g, ' ').trim();
      if (tx) lines.push({ text: tx, conf: l.confidence ?? 0, x: l.bbox.x0 / k, y: y0 + l.bbox.y0 / k, h: (l.bbox.y1 - l.bbox.y0) / k, w: (l.bbox.x1 - l.bbox.x0) / k });
    }
    return { text: data.text || '', lines };
  };
  // Name oben: große Schrift, keine Vergrößerung nötig. Fußzeile: winzige Nummern, vergrößern.
  const [top, bot] = await Promise.all([read(w1, 0, 0.17, 1), read(w2, 0.8, 1, 1.8)]);
  recycleOcr();
  return { text: top.text + '\n' + bot.text, bottomText: bot.text, lines: [...top.lines, ...bot.lines], width: canvas.width, height: canvas.height };
}
// Tesseract wird nach vielen Durchgängen langsamer (Speicher wächst): Leser regelmäßig neu starten
let ocrRuns = 0;
function recycleOcr() {
  if (++ocrRuns < 60) return;
  ocrRuns = 0;
  const a = workerP, b = worker2P; workerP = null; worker2P = null;
  for (const p of [a, b]) p?.then((w) => w.terminate()).catch(() => {});
  if (!isNative()) setTimeout(() => { getWorker().catch(() => {}); getWorker2().catch(() => {}); }, 50);
}
export function warmup() { if (isNative() && nativeOk !== false) return Promise.resolve(null); return Promise.all([getWorker(), getWorker2()]).catch(() => null); }
export async function terminate() { if (workerP) { (await workerP).terminate(); workerP = null; } }

/* ---------------- Hinweise aus dem Text ---------------- */
const RULES = {
  pokemon: [/\b(KP|HP)\s?\d{2,3}\b/, /schw[aä]che|weakness/i, /resistenz|resistance/i, /r[uü]ckzug|retreat/i, /pok[eé]mon/i, /entwickelt sich|evolves from/i, /\bbasis\b|\bbasic\b/i, /phase\s?\d|stage\s?\d/i, /trainer|energie|energy/i],
  mtg: [/wizards of the coast/i, /kreatur|creature/i, /spontanzauber|instant/i, /hexerei|sorcery/i, /verzauberung|enchantment/i, /artefakt|artifact/i, /planeswalker/i, /\billus\.?/i, /legend[aä]r|legendary/i, /\b(tap|tappe|enttappe)\b/i, /\b[A-Z0-9]{3}\s?[•·*]\s?(EN|DE|FR|IT|ES|PT|JA)\b/],
  yugioh: [/\bATK\s?\/|\/\s?DEF\b|\bDEF\s?\//i, /\b[A-Z0-9]{2,5}-(EN|DE|FR|IT|SP|PT|JP)?\d{3}\b/, /\b(effekt|effect|ungeheuer|monster)\b/i, /\[.*(krieger|warrior|drache|dragon|zauberer|spellcaster|fiend|unterweltler).*\]/i, /zauberkarte|spell card|fallenkarte|trap card/i, /konami/i],
  lorcana: [/lorcana/i, /\bdisney\b/i, /\b\d{1,3}\/\d{3}\s?[•·]\s?(EN|DE|FR|IT)\s?[•·]\s?\d/, /\b(storyborn|dreamborn|floodborn|traumgeboren|sagengeboren)\b/i],
  onepiece: [/one piece/i, /\b(OP|ST|EB|PRB)\d{2}-\d{3}\b/, /\b(DON!!|don!!)/, /\bcounter\b/i],
  fab: [/flesh and blood/i, /legend story studios/i],
  digimon: [/digimon/i, /\b(BT|EX|ST)\d{1,2}-\d{3}\b/],
  swu: [/star wars/i, /\bunlimited\b/i],
  sports: [/\b(panini|topps|upper deck|prizm|donruss|bowman|fleer|select|optic|mosaic)\b/i, /\brookie\b|\bRC\b/, /\bbundesliga|premier league|nba|nfl|mlb|nhl|uefa|fifa\b/i],
};
export function detectGame(text) {
  const scores = {};
  for (const [g, rs] of Object.entries(RULES).filter(([g]) => GAMES4.includes(g))) scores[g] = rs.reduce((s, r) => s + (r.test(text) ? 1 : 0), 0);
  const best = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  return { game: best[0][1] > 0 ? best[0][0] : null, scores, ranked: best.filter(([, s]) => s > 0).map(([g]) => g) };
}

/* ---------------- Sprache der Karte ---------------- */
// Woran man die Druck-Sprache erkennt: Sprachkürzel in Set-/Druckcodes (Magic „• DE“, Lorcana „• DE •“,
// Yu-Gi-Oh „LOB-DE005“) und typische Wörter der Fußzeile (Pokémon: Schwäche/Resistenz/Rückzug, KP/HP/PV/PS).
// Text ohne Akzente, klein geschrieben (wie norm()).
const LANG_WORDS = {
  de: [/\bschw ?a ?e?che\b/, /\bresistenz\b/, /\bru ?e?ckzug/, /\bentwickelt sich\b/, /\bbasis\b/, /\bfa ?e?higkeit\b/, /\bkp ?\d/, /\bphase ?\d/, /\billustr? /, /\bkreatur\b/, /\bspontanzauber\b/, /\bhexerei\b/, /\bverzauberung\b/, /\bungeheuer\b/, /\bzauberkarte\b/, /\bfallenkarte\b/, /\beffekt\b/],
  en: [/\bweakness\b/, /\bresistance\b/, /\bretreat\b/, /\bevolves\b/, /\bbasic\b/, /\bability\b/, /\bhp ?\d/, /\bstage ?\d/, /\bcreature\b/, /\binstant\b/, /\bsorcery\b/, /\benchantment\b/, /\bspell card\b/, /\btrap card\b/, /\beffect\b/],
  fr: [/\bfaiblesse\b/, /\bretraite\b/, /\bevolue\b/, /\btalent\b/, /\bpv ?\d/, /\bde base\b/, /\bniveau ?\d/, /\bcreature\b.*\bephemere\b/, /\bephemere\b/, /\brituel\b/, /\bcarte magie\b/, /\bcarte piege\b/],
  it: [/\bdebolezza\b/, /\bresistenza\b/, /\britirata\b/, /\bsi evolve\b/, /\babilita\b/, /\bfase ?\d/, /\bistantaneo\b/, /\bstregoneria\b/, /\bincantesimo\b/, /\bcarta magia\b/, /\bcarta trappola\b/],
  es: [/\bdebilidad\b/, /\bresistencia\b/, /\bretirada\b/, /\bevoluciona\b/, /\bhabilidad\b/, /\bfase ?\d/, /\binstantaneo\b/, /\bconjuro\b/, /\bencantamiento\b/, /\bcarta magica\b/, /\bcarta de trampa\b/],
  pt: [/\bfraqueza\b/, /\bresistencia\b/, /\brecuo\b/, /\bevolui\b/, /\bhabilidade\b/, /\bestagio ?\d/, /\bmagica instantanea\b/, /\bfeitico\b/],
};
const CODE_LANG = { EN: 'en', E: 'en', DE: 'de', G: 'de', FR: 'fr', F: 'fr', IT: 'it', I: 'it', ES: 'es', SP: 'es', S: 'es', PT: 'pt', P: 'pt', JA: 'ja', JP: 'ja', KR: 'ko', KO: 'ko' };
// Liefert { lang, sure } oder null. text = OCR-Rohtext, names = { de, en, local } bekannte Kartennamen.
export function detectLanguage(text, game, names = {}) {
  const raw = String(text || '');
  // 1) Sprachkürzel im Druckcode (sehr sicher)
  const mtg = raw.match(/\b[A-Z0-9]{3,5}\s?[•·*°+«»-]\s?(EN|DE|FR|IT|ES|PT|JA)\b/);
  if (mtg) return { lang: CODE_LANG[mtg[1]], sure: true };
  const lor = raw.match(/\b\d{1,3}\s?\/\s?\d{3}\s?[•·*°+«»-]?\s?(EN|DE|FR|IT|JA)\b/);
  if (lor) return { lang: CODE_LANG[lor[1]], sure: true };
  if (game === 'yugioh') {
    const y = raw.match(/\b[A-Z0-9]{2,5}-(EN|DE|FR|IT|SP|PT|JP|KR|E|G|F|I|S|P)\d{3}\b/);
    if (y) return { lang: CODE_LANG[y[1]], sure: true };
  }
  // Japanische/koreanische Zeichen (falls die Texterkennung sie überhaupt liefert)
  if (/[\u3040-\u30ff]/.test(raw)) return { lang: 'ja', sure: false };
  if (/[\uac00-\ud7af]/.test(raw)) return { lang: 'ko', sure: false };
  const n = norm(raw.replace(/\s+/g, ' '));
  const score = {};
  for (const [l, rs] of Object.entries(LANG_WORDS)) score[l] = rs.reduce((s, r) => s + (r.test(n) ? 1 : 0), 0);
  // 2) Kartenname: steht oben der deutsche oder der englische Name?
  // Name steht oben; bei gesammeltem Text mehrerer Versuche in jeder gelesenen Zeile suchen
  const lines = raw.split('\n').map((x) => x.trim()).filter((x) => x.length >= 3);
  const has = (name) => name && name.length >= 3 && (n.includes(norm(name)) || lines.some((x) => sim(x.replace(/\b(KP|HP|PV|PS)\s?\d.*$/i, ''), name) >= 0.85));
  if (names.de && names.en && norm(names.de) !== norm(names.en)) {
    if (has(names.de) && !has(names.en)) score.de += 2;
    if (has(names.en) && !has(names.de)) score.en += 2;
  }
  const best = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (!best[0][1] || best[0][1] === best[1][1]) return null;
  return { lang: best[0][0], sure: best[0][1] - best[1][1] >= 2 };
}
// Cardmarket-Sprachnummern für den Angebotsfilter (?language=)
const CM_LANG = { en: 1, fr: 2, de: 3, es: 4, it: 5, zh: 6, ja: 7, pt: 8, ru: 9, ko: 10 };
export const CM_SLUG = { mtg: 'Magic', pokemon: 'Pokemon', yugioh: 'YuGiOh', lorcana: 'Lorcana', onepiece: 'OnePiece', fab: 'FleshAndBlood', digimon: 'Digimon', swu: 'StarWarsUnlimited', dbs: 'DragonBallSuper', weiss: 'WeissSchwarz', vanguard: 'Vanguard', riftbound: 'Riftbound' };
// Angebotsliste der Karte auf Cardmarket, gefiltert auf die Sprache der Karte.
// Mit Produktnummer direkt die Karte (wie Scryfall verlinkt), sonst die Suche.
export function cmOffersUrl(card, siteLang = 'de') {
  const slug = CM_SLUG[card.game]; if (!slug) return null;
  const q = new URLSearchParams();
  if (card.cmId) q.set('idProduct', card.cmId); else q.set('searchString', card.nameEn || card.name);
  const l = CM_LANG[String(card.language || '').slice(0, 2).toLowerCase()];
  if (l) q.set('language', l);
  return `https://www.cardmarket.com/${siteLang === 'en' ? 'en' : 'de'}/${slug}/Products${card.cmId ? '' : '/Search'}?${q}`;
}

const trimJunk = (s) => { const w = s.split(' ').filter((x) => /[A-Za-zÄÖÜäöüß]/.test(x)); while (w.length > 1 && w[0].length <= 2 && !/^[A-ZÄÖÜ][a-zäöü]$/.test(w[0])) w.shift(); while (w.length > 1 && w[w.length - 1].length <= 2 && !/^(of|ex|EX|GX|V|II|IV|de|la)$/.test(w[w.length - 1])) w.pop(); return w.join(' '); };
const clean = (s) => trimJunk(s.replace(/[|_~`^"“”„»«<>{}[\]\\=+*#@$%§]/g, ' ').replace(/\b(KP|HP)\s?\d+.*$/i, '').replace(/\s+\d+\s*$/, '').replace(/\s+/g, ' ').trim());
export function extractHints(o) {
  const t = o.text;
  const h = {};
  const num = t.match(/\b(\d{1,3})\s?\/\s?(\d{2,3})\b/); if (num) { h.number = num[1].replace(/^0+(?=\d)/, ''); h.total = num[2]; }
  // Kartencodes wie OP01-001, BT1-084, LSS/W69-E001 (One Piece, Digimon, Weiß Schwarz, …)
  h.codes = [...new Set((t.match(/\b(?:[A-Z0-9]{1,6}\/)?[A-Z0-9]{2,6}-[A-Z]{0,2}\d{2,3}[A-Za-z]?\b/g) || []))];
  const ygo = t.match(/\b([A-Z0-9]{2,5})-([A-Z]{2})?(\d{3})\b/); if (ygo) h.ygoCode = ygo[0];
  const op = t.match(/\b((?:OP|ST|EB|PRB)\d{2}-\d{3})\b/); if (op) h.opCode = op[1];
  const mset = t.match(/\b([A-Z0-9]{3,5})\s?[•·*]\s?(EN|DE|FR|IT|ES|PT|JA)\b/); if (mset) { h.setCode = mset[1].toLowerCase(); h.lang = mset[2].toLowerCase(); }
  // Namenskandidaten: Zeilen im oberen Drittel, größte Schrift zuerst
  const top = o.lines.filter((l) => l.y < o.height * 0.4 && /[A-Za-zÄÖÜäöüß]{3,}/.test(l.text) && l.conf > 30);
  const letters = (t) => (t.match(/[A-Za-zÄÖÜäöüß]/g) || []).length;
  const rank = (l) => l.h * Math.min(1, letters(l.text) / 4) * (l.conf / 100) * (l.y < o.height * 0.18 ? 1.3 : 1);
  const pool = (top.length ? top : o.lines).slice().sort((a, b) => rank(b) - rank(a));
  const names = [];
  for (const l of pool) {
    const c = clean(l.text);
    if (c.length >= 3 && c.length <= 40 && !names.includes(c)) names.push(c);
    // auch die längste Wortgruppe allein (OCR hängt oft Symbole an)
    const m = c.match(/[A-Za-zÄÖÜäöüßéè'’,.\- ]{3,}/); if (m && m[0].trim().length >= 3 && !names.includes(m[0].trim())) names.push(m[0].trim());
    if (names.length >= 6) break;
  }
  // Varianten: „CelebiV“ -> „Celebi V“ und „Celebi“ (Pokémon-Suffixe werden oft ohne Leerzeichen gelesen)
  for (const n of [...names]) {
    const m = n.match(/^(.*?[a-zäöüé])\s?(V|VMAX|VSTAR|GX|EX|ex|LV\.?X|BREAK|Prime)$/);
    if (m) { for (const v of [`${m[1]} ${m[2]}`, `${m[1]}-${m[2]}`, m[1]]) if (!names.includes(v)) names.push(v); }
  }
  h.names = names;
  // Bei manchen Spielen (One Piece, Weiß Schwarz) steht der Name unten: alle Zeilen nach Schriftgröße
  h.namesAll = [...new Set(o.lines.filter((l) => /[A-Za-zÄÖÜäöüß]{3,}/.test(l.text) && l.conf > 40).sort((a, b) => rank(b) - rank(a)).map((l) => clean(l.text)).filter((c) => c.length >= 3 && c.length <= 40))].slice(0, 10);
  h.text = norm(t.replace(/\s+/g, ' '));
  return h;
}

/* ---------------- Ähnlichkeit ---------------- */
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').trim();
function lev(a, b) {
  const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[n];
}
export function sim(a, b) { a = norm(a); b = norm(b); if (!a || !b) return 0; if (a === b) return 1; if (b.includes(a) || a.includes(b)) return 0.85 * Math.min(a.length, b.length) / Math.max(a.length, b.length) + 0.15; return 1 - lev(a, b) / Math.max(a.length, b.length); }

// Anteil markanter Wörter (Flavor-Text, Illustrator, Attacken) eines Drucks, die im gelesenen Text vorkommen.
function overlap(ocrNorm, ...parts) {
  if (!ocrNorm) return 0;
  const words = [...new Set(norm(parts.filter(Boolean).join(' ')).split(' ').filter((w) => w.length >= 4))];
  if (words.length < 2) return 0;
  return words.filter((w) => ocrNorm.includes(w)).length / words.length;
}

/* ---------------- Datenbanken ---------------- */
// Schneller Cardmarket-Preis direkt aus den Kartendaten (ohne weitere Abfrage)
function cmQuick(low, avg, trend, avg30) {
  const n = (v) => { const x = parseFloat(v); return isFinite(x) && x > 0 ? x : null; };
  low = n(low); avg = n(avg); trend = n(trend); avg30 = n(avg30);
  const mid = avg ?? trend ?? avg30; if (mid == null && low == null) return null;
  const vals = [avg, trend, avg30].filter((v) => v != null);
  return { currency: 'EUR', low: low ?? mid, avg: mid, high: vals.length ? Math.max(...vals) : mid, source: 'Cardmarket' };
}
async function getJson(url, ms = 12000) {
  const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), ms);
  try { const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } }); if (!r.ok) return null; return await r.json(); }
  catch { return null; } finally { clearTimeout(tm); }
}
const yearOf = (d) => (d ? Number(String(d).slice(0, 4)) || null : null);

// --- Magic (Scryfall) ---
function fromScryfall(c) {
  const img = c.image_uris?.normal || c.card_faces?.[0]?.image_uris?.normal || null;
  return {
    game: 'mtg', gameLabel: GAME_LABELS.mtg, name: c.printed_name || c.name, nameEn: c.name, typ: c.printed_type_line || c.type_line,
    motiv: c.flavor_text || null, setName: c.set_name, setCode: c.set, number: c.collector_number, year: yearOf(c.released_at),
    rarity: c.rarity, language: c.lang, foil: Array.isArray(c.finishes) && !c.finishes.includes('nonfoil'), kuenstler: c.artist, image: img, link: c.scryfall_uri, sourceDb: 'Scryfall',
    cm: cmQuick(null, c.prices?.eur ?? c.prices?.eur_foil, null), // Scryfall-Preis in EUR = Cardmarket-Trend
    cmId: c.cardmarket_id || null, cmUrl: c.purchase_uris?.cardmarket || null,
    cmData: { normal: c.prices?.eur ? { trend: Number(c.prices.eur) } : null, foil: c.prices?.eur_foil ? { trend: Number(c.prices.eur_foil) } : null },
  };
}
async function lookupMtg(h) {
  // zuerst offline in der Kartendatenbank; nur wenn dort nichts Sicheres steht, Scryfall fragen
  const db = await lookupKdb(h, 'mtg').catch(() => null);
  if (db?.some((x) => x.score >= 0.85)) return db;
  const out = [...(db || [])];
  if (h.setCode && h.number) {
    const c = await getJson(`https://api.scryfall.com/cards/${encodeURIComponent(h.setCode)}/${encodeURIComponent(h.number)}${h.lang && h.lang !== 'en' ? '/' + h.lang : ''}`);
    if (c?.object === 'card') out.push({ card: fromScryfall(c), score: 1 });
  }
  for (const n of h.names.slice(0, 4)) {
    if (out.length && out[0].score >= 0.9) break;
    let c = await getJson('https://api.scryfall.com/cards/named?fuzzy=' + encodeURIComponent(n));
    if (c?.object === 'card') {
      let sc = sim(n, c.name);
      if (sc < 0.6) { // evtl. fremdsprachiger Name (z.B. Blitzschlag): gedruckten Namen prüfen
        const f = await getJson('https://api.scryfall.com/cards/search?unique=prints&q=' + encodeURIComponent(`!"${c.name}" lang:any`));
        const hit = (f?.data || []).map((x) => ({ x, s: sim(n, x.printed_name || x.name) })).sort((a, b) => b.s - a.s)[0];
        if (hit && hit.s > sc) { out.push({ card: fromScryfall(hit.x), score: hit.s }); continue; }
      }
      out.push({ card: fromScryfall(c), score: sc - 0.01 }); continue;
    }
    for (const lang of ['de', 'any']) {
      const s = await getJson('https://api.scryfall.com/cards/search?unique=prints&q=' + encodeURIComponent(`${n} lang:${lang}`));
      for (const x of (s?.data || []).slice(0, 6)) out.push({ card: fromScryfall(x), score: Math.max(sim(n, x.printed_name), sim(n, x.name)) });
      if (s?.data?.length) break;
    }
  }
  // andere Drucke der besten Karte (für Auswahl des richtigen Sets)
  const best = out.sort((a, b) => b.score - a.score)[0];
  if (best && !(h.fast && !h.number && !h.setCode && best.score >= 0.9)) {
    const lang = h.lang || (best.card.language && best.card.language !== 'en' ? best.card.language : '');
    const s = await getJson('https://api.scryfall.com/cards/search?unique=prints&q=' + encodeURIComponent(`!"${best.card.nameEn}"` + (lang && lang !== 'en' ? ` lang:${lang}` : '')));
    for (const x of (s?.data || []).slice(0, 40)) {
      let sc = best.score - 0.05; if (h.number && x.collector_number === h.number) sc += 0.1; if (h.setCode && x.set === h.setCode) sc += 0.1;
      sc += 0.25 * overlap(h.text, x.flavor_text || x.card_faces?.[0]?.flavor_text, x.artist);
      out.push({ card: fromScryfall(x), score: sc });
    }
  }
  return out;
}

// --- Pokémon (TCGdex) ---
const setCache = new Map();
async function tcgdexSet(lang, id) {
  const k = lang + id; if (!setCache.has(k)) setCache.set(k, getJson(`https://api.tcgdex.net/v2/${lang}/sets/${encodeURIComponent(id)}`));
  return setCache.get(k);
}
async function fromTcgdex(lang, brief) {
  const c = await getJson(`https://api.tcgdex.net/v2/${lang}/cards/${encodeURIComponent(brief.id)}`);
  if (!c) return null;
  const set = c.set?.id ? await tcgdexSet(lang, c.set.id) : null;
  return {
    game: 'pokemon', gameLabel: GAME_LABELS.pokemon, name: c.name, typ: [c.category, c.stage].filter(Boolean).join(', '),
    motiv: c.description || null, setName: c.set?.name, setCode: c.set?.id, number: c.localId + (set?.cardCount?.official ? '/' + set.cardCount.official : ''),
    year: yearOf(set?.releaseDate), rarity: c.rarity, language: lang, foil: false, variante: null, kuenstler: c.illustrator,
    image: c.image ? c.image + '/high.webp' : null, link: null, sourceDb: 'TCGdex',
    cm: cmQuick(c.pricing?.cardmarket?.low, c.pricing?.cardmarket?.avg, c.pricing?.cardmarket?.trend, c.pricing?.cardmarket?.avg30), cmData: c.pricing?.cardmarket || null, _localId: c.localId, _total: set?.cardCount?.official,
    _words: [c.description, c.illustrator, ...(c.attacks || []).map((a) => a.name + ' ' + (a.effect || '')), ...(c.abilities || []).map((a) => a.name)].filter(Boolean).join(' '),
  };
}
let setsP = null;
async function pokemonByNumber(h) {
  if (!h.number || !h.total) return [];
  setsP = setsP || getJson('https://api.tcgdex.net/v2/de/sets');
  const sets = (await setsP) || [];
  const hits = sets.filter((x) => String(x.cardCount?.official) === h.total).slice(0, 6);
  const out = [];
  for (const st of hits) {
    for (const id of [`${st.id}-${h.number}`, `${st.id}-${h.number.padStart(3, '0')}`]) {
      const card = await fromTcgdex('de', { id });
      if (card) { const s = Math.max(...h.names.map((n) => sim(n, card.name)), 0); out.push({ card, score: 0.75 + 0.25 * s + 0.2 * overlap(h.text, card._words) }); break; }
    }
  }
  return out;
}
// Schneller Weg: Liste aller Pokémon-Karten (Name, Nummer, ID) einmal laden und im Gerät zwischenspeichern.
// Abgleich von Name + Nummer passiert dann lokal; nur die gefundene Karte wird noch abgefragt.
const IDX_TTL = 3 * 864e5;
async function cachedJson(url, ms = 30000, ttl = IDX_TTL) {
  try {
    const c = await caches.open('kartenapp-index');
    const hit = await c.match(url);
    if (hit && Date.now() - Number(hit.headers.get('x-saved') || 0) < ttl) return await hit.json();
    const d = await getJson(url, ms);
    if (d) await c.put(url, new Response(JSON.stringify(d), { headers: { 'content-type': 'application/json', 'x-saved': String(Date.now()) } }));
    else if (hit) return await hit.json();
    return d;
  } catch { return getJson(url, ms); }
}
const pokeIdx = {};
function pokeIndex(lang) {
  if (!pokeIdx[lang]) {
    pokeIdx[lang] = (async () => {
      const [list, sets] = await Promise.all([cachedJson(`https://api.tcgdex.net/v2/${lang}/cards`), cachedJson(`https://api.tcgdex.net/v2/${lang}/sets`)]);
      if (!Array.isArray(list) || !list.length) throw new Error('kein Index');
      const total = new Map((sets || []).map((x) => [x.id, String(x.cardCount?.official ?? '')]));
      const byName = new Map();
      for (const c of list) { const k = norm(c.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(c); }
      return { list, byName, names: [...byName.keys()], total };
    })();
    pokeIdx[lang].catch(() => { delete pokeIdx[lang]; });
  }
  return pokeIdx[lang];
}
export function preloadIndex(game) { if (!game || game === 'auto' || game === 'pokemon') { pokeIndex('de').catch(() => {}); pokeIndex('en').catch(() => {}); } }
const setOf = (id) => id.slice(0, id.lastIndexOf('-'));
async function lookupPokemonFast(h) {
  const idx = await Promise.allSettled(['de', 'en'].map((l) => pokeIndex(l).then((x) => ({ lang: l, ...x }))));
  const ok = idx.filter((x) => x.status === 'fulfilled').map((x) => x.value);
  if (!ok.length) return null; // Index nicht verfügbar: alter Weg
  const cands = [];
  const names = (h.names || []).filter((n) => n.length >= 3).slice(0, 6);
  for (const ix of ok) {
    for (const n of names) {
      const nn = norm(n);
      let hits = ix.byName.has(nn) ? [{ k: nn, s: 1 }] : [];
      if (!hits.length) hits = ix.names.map((k) => ({ k, s: sim(nn, k) })).filter((x) => x.s >= 0.72).sort((a, b) => b.s - a.s).slice(0, 3);
      for (const { k, s } of hits) for (const c of ix.byName.get(k)) {
        let sc = s * 0.9;
        const lid = String(c.localId).replace(/^0+(?=\d)/, '');
        if (h.number && lid === h.number) sc += 0.15;
        if (h.total && ix.total.get(setOf(c.id)) === h.total) sc += 0.08;
        cands.push({ lang: ix.lang, c, sc });
      }
    }
    // kein Name lesbar, aber Nummer/Gesamtzahl: über die Nummer
    if (!cands.length && h.number && h.total) {
      for (const c of ix.list) if (String(c.localId).replace(/^0+(?=\d)/, '') === h.number && ix.total.get(setOf(c.id)) === h.total) cands.push({ lang: ix.lang, c, sc: 0.7 });
    }
  }
  if (!cands.length) return [];
  cands.sort((a, b) => b.sc - a.sc);
  const seen = new Set(); const top = cands.filter((x) => (seen.has(x.c.id) ? false : seen.add(x.c.id))).slice(0, h.number ? 4 : 8);
  const full = await Promise.all(top.map((x) => fromTcgdex(x.lang, x.c).then((card) => card && { card, score: x.sc + 0.1 * overlap(h.text, card._words) })));
  return full.filter(Boolean);
}
async function lookupPokemon(h) {
  // TCGdex-Liste nicht erreichbar: Namensliste der Kartendatenbank (de + en)
  const fast = (await lookupPokemonFast(h).catch(() => null)) ?? (await lookupKdb(h, 'pokemon').catch(() => null));
  if (fast && fast.some((x) => x.score >= 0.75)) return fast;
  const out = [...(fast || []), ...(await pokemonByNumber(h))];
  if (out.some((x) => x.score >= 0.9)) return out;
  for (const lang of ['de', 'en']) {
    for (const n of h.names.slice(0, 7)) {
      if (n.length < 4) continue;
      const list = await getJson(`https://api.tcgdex.net/v2/${lang}/cards?name=${encodeURIComponent(n)}`);
      if (!Array.isArray(list) || !list.length) continue;
      let cands = list.map((b) => ({ b, s: sim(n, b.name) }));
      if (h.number) { const hit = cands.filter((x) => String(x.b.localId).replace(/^0+(?=\d)/, '') === h.number); if (hit.length) cands = hit.map((x) => ({ ...x, s: x.s + 0.1 })); }
      cands = cands.sort((a, b) => b.s - a.s).slice(0, 16);
      const full = await Promise.all(cands.map((x) => fromTcgdex(lang, x.b).then((card) => card && { card, score: x.s + (h.total && String(card._total) === h.total ? 0.1 : 0) + 0.25 * overlap(h.text, card._words) })));
      out.push(...full.filter(Boolean));
      if (out.some((x) => x.score >= 1)) return out;
    }
    if (out.length) return out;
  }
  return out;
}

// --- Yu-Gi-Oh! (YGOPRODeck) ---
function fromYgo(c, set) {
  return {
    game: 'yugioh', gameLabel: GAME_LABELS.yugioh, name: c.name, typ: [c.type, c.race, c.attribute].filter(Boolean).join(', '), motiv: null,
    setName: set?.set_name || c.card_sets?.[0]?.set_name, setCode: set?.set_code || c.card_sets?.[0]?.set_code, number: set?.set_code || null,
    year: null, rarity: set?.set_rarity || c.card_sets?.[0]?.set_rarity, language: null, foil: false,
    image: c.card_images?.[0]?.image_url || null, link: c.ygoprodeck_url, sourceDb: 'YGOPRODeck',
    cm: cmQuick(null, null, c.card_prices?.[0]?.cardmarket_price),
  };
}
async function lookupYgo(h) {
  const out = [];
  if (h.ygoCode) {
    const en = h.ygoCode.replace(/-([A-Z]{2})?(\d{3})$/, '-EN$2');
    const s = (await getJson('https://db.ygoprodeck.com/api/v7/cardsetsinfo.php?setcode=' + encodeURIComponent(h.ygoCode))) || (await getJson('https://db.ygoprodeck.com/api/v7/cardsetsinfo.php?setcode=' + encodeURIComponent(en)));
    if (s?.name) { const c = await getJson('https://db.ygoprodeck.com/api/v7/cardinfo.php?id=' + s.id); if (c?.data?.[0]) out.push({ card: { ...fromYgo(c.data[0], s), setCode: h.ygoCode, number: h.ygoCode }, score: 1 }); }
  }
  if (!out.length) for (const n of h.names.slice(0, 3)) {
    for (const lang of ['', 'de']) {
      const c = await getJson(`https://db.ygoprodeck.com/api/v7/cardinfo.php?fname=${encodeURIComponent(n)}${lang ? '&language=' + lang : ''}&num=8&offset=0`);
      for (const x of c?.data || []) out.push({ card: fromYgo(x), score: sim(n, x.name) });
    }
  }
  return out;
}

// --- Disney Lorcana (Lorcast) ---
async function lookupLorcana(h) {
  const db = await lookupKdb(h, 'lorcana').catch(() => null);
  if (db?.some((x) => x.score >= 0.85)) return db;
  const out = [...(db || [])];
  for (const n of h.names.slice(0, 3)) {
    const r = await getJson('https://api.lorcast.com/v0/cards/search?q=' + encodeURIComponent(n));
    for (const c of (r?.results || []).slice(0, 8)) out.push({
      score: sim(n, c.name) + (h.number && String(c.collector_number) === h.number ? 0.1 : 0),
      card: { game: 'lorcana', gameLabel: GAME_LABELS.lorcana, name: c.name + (c.version ? ' – ' + c.version : ''), typ: (c.type || []).join(', '), motiv: c.flavor_text || null,
        setName: c.set?.name, setCode: c.set?.code, number: c.collector_number, year: yearOf(c.released_at), rarity: c.rarity, language: c.lang, foil: false,
        kuenstler: (c.illustrators || []).join(', '), image: c.image_uris?.digital?.normal || null, link: null, sourceDb: 'Lorcast' },
    });
  }
  return out;
}

// --- Alle weiteren Spiele: tägliche Preisdatei als Kartenliste ---
const dataCache = new Map();
function priceData(game) {
  if (!dataCache.has(game)) { const p = getJson(DATA_BASE + game + '.json', 60000); dataCache.set(game, p); p.then((d) => { if (!d) dataCache.delete(game); }); }
  return dataCache.get(game);
}
const codeKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
const baseName = (s) => String(s || '').replace(/\s*\([^)]*\)/g, '').replace(/\s+-\s+[A-Z0-9/]+-[A-Z0-9]+$/, '').trim();
// Hilfen je Spiel einmal vorbereiten (Kartenzeilen, Cardmarket-Zuordnung)
const dataHelp = new Map();
async function dataHelpers(game) {
  if (dataHelp.has(game)) return dataHelp.get(game);
  const d = await priceData(game);
  if (!d) return null;
  const rows = d.tp?.length ? d.tp : (d.cm || []).map((r) => [r[0], null, null, (/\(([^)]+)\)\s*$/.exec(r[0]) || [])[1] || null, null]);
  const toCard = (r) => ({
    game, gameLabel: GAME_LABELS[game] || d.label || game, name: baseName(r[0]), variante: (r[0].match(/\(([^)]+)\)/g) || []).map((x) => x.slice(1, -1)).filter((x) => !/^[\d\s-]+$/.test(x) && !codeKey(r[3]).endsWith(codeKey(x))).join(', ') || null,
    setName: r[1], setCode: r[2], number: r[3], year: null, rarity: null, language: null, foil: /foil|holo|gold|parallel/i.test(r[0]),
    image: r[4] ? `https://tcgplayer-cdn.tcgplayer.com/product/${r[4]}_in_1000x1000.jpg` : null,
    link: null, sourceDb: t('p.cardList'), cm: cmOf(r),
  });
  // Cardmarket-Zeilen nach Code im Namen, z.B. "Roronoa Zoro (OP01-001)"
  const cmBy = new Map();
  for (const r of d.cm || []) { const m = /\(([^)]+)\)\s*$/.exec(r[0]); const k = codeKey(m ? m[1] : '') + '|' + norm(baseName(r[0])); if (!cmBy.has(k)) cmBy.set(k, r); }
  const cmOf = (r) => { const x = cmBy.get(codeKey(r[3]) + '|' + norm(baseName(r[0]))); return x ? cmQuick(x[2], x[3], x[4], x[5]) : null; };
  const byPid = new Map(rows.filter((r) => r[4]).map((r) => [String(r[4]), r]));
  const hp = { rows, toCard, byPid };
  dataHelp.set(game, hp); return hp;
}
async function lookupPriceData(h, game) {
  const hp = await dataHelpers(game);
  if (!hp) return [];
  const { rows, toCard } = hp;
  const out = [];
  const names = [...new Set([...(h.names || []), ...(h.namesAll || [])])].slice(0, 12);
  const nameScore = (r) => names.length ? Math.max(...names.map((n) => sim(n, baseName(r[0])))) : 0;
  // 1) Kartencode (sehr eindeutig)
  const codes = (h.codes || []).map(codeKey).filter((c) => c.length >= 5);
  if (codes.length) {
    for (const r of rows) { const k = codeKey(r[3]); if (k && codes.includes(k)) out.push({ card: toCard(r), score: 0.85 + 0.15 * nameScore(r) }); }
  }
  // 2) Name (unscharf)
  if (!out.some((x) => x.score >= 0.95) && names.length) {
    const seen = new Map();
    for (const r of rows) { const b = baseName(r[0]); if (!seen.has(b)) seen.set(b, []); seen.get(b).push(r); }
    const scored = [...seen.keys()].map((b) => ({ b, s: Math.max(...names.map((n) => sim(n, b))) })).filter((x) => x.s >= 0.6).sort((a, b) => b.s - a.s).slice(0, 4);
    for (const { b, s } of scored) for (const r of seen.get(b).slice(0, 8)) out.push({ card: toCard(r), score: s * 0.95 + 0.05 * overlap(h.text, r[1]) });
  }
  return out;
}

/* ---------------- Bildabgleich (wie die großen Scanner-Apps) ---------------- */
const BILD_BASE = 'https://raw.githubusercontent.com/turbodragune-sketch/karten-app/bilddaten/';
const bildIdx = {};
// Web Worker für die grobe Bildsuche (fällt auf das Rechnen im Vordergrund zurück, falls nicht verfügbar)
let worker = null, wSeq = 0; const wWait = new Map(); const wGames = new Set();
function getWorker3() {
  if (worker === null) {
    try {
      worker = new Worker(new URL('./bildsuche.worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const f = wWait.get(e.data.id); if (f) { wWait.delete(e.data.id); f(e.data.res || e.data.top || null); } };
      worker.onerror = () => { worker = false; wWait.forEach((f) => f(null)); wWait.clear(); };
    } catch { worker = false; }
  }
  return worker || null;
}
function workerSend(game, ix) { const w = getWorker3(); if (w && !wGames.has(game)) { w.postMessage({ type: 'load', game, hashes: ix.hashes.slice(), cols: ix.c || null }); wGames.add(game); } }
// kompletter Bildabgleich im Worker; null = Worker nicht verfügbar oder noch mit dem letzten Bild beschäftigt.
// Immer nur ein Bild gleichzeitig: Ist das Handy mal langsam, stauen sich sonst Aufträge im Worker, und
// nach einer Zeitüberschreitung rechnete früher der Vordergrund zusätzlich mit (die App wurde immer zäher).
let scanBusy = false;
function workerScan(msg) {
  const w = getWorker3(); if (!w) return null;
  if (scanBusy) return Promise.resolve(false);
  scanBusy = true;
  return new Promise((res) => {
    const id = ++wSeq; let done = false;
    wWait.set(id, (r) => { scanBusy = false; if (!done) { done = true; res(r || false); } });
    w.postMessage({ ...msg, id }, [msg.px.buffer]);
    setTimeout(() => { if (!done) { done = true; res(false); } }, 4000);
    setTimeout(() => { if (wWait.delete(id)) scanBusy = false; }, 20000);
  });
}
export function loadBildIndex(game) {
  if (!bildIdx[game]) {
    bildIdx[game] = { p: cachedJson(BILD_BASE + game + '.json', 90000, 864e5).then((j) => { if (!j?.ids?.length) throw new Error('leer'); const ix = decodeIndex(j); bildIdx[game].ix = ix; workerSend(game, ix); return ix; }) };
    bildIdx[game].p.catch(() => { setTimeout(() => delete bildIdx[game], 60000); });
  }
  return bildIdx[game].p;
}
// Basis-Energien haben einen eigenen kleinen Index (pkenergie), der bei Pokémon immer mitläuft
export const bildGames = (game) => (game && game !== 'auto' ? (game === 'pokemon' ? ['pokemon', 'pkenergie'] : [game]) : [...GAMES4, 'pkenergie']);
// Bild-Index für diese Kartenart schon geladen? Dann kommt die Erkennung über das Bild, nicht über den Text
export const bildReady = (game) => bildGames(game).some((g) => bildIdx[g]?.ix);
export function preloadBild(game) { for (const g of bildGames(game)) loadBildIndex(g).catch(() => {}); }
let hcv = null, hctx = null;
const bWorkerOk = () => !!getWorker3();
const SCAN_W = 220; // Breite des kleinen Suchbilds (Kartenrand + Fingerabdruck); klein = schnell
// src: Video/Canvas/Bild, r: Rahmen-Ausschnitt {sx, sy, sw, sh}. Nur bereits geladene Indizes werden genutzt.
// Sucht die Karte etwas großzügiger als der Rahmen (sie liegt selten genau darin), zieht sie gerade und vergleicht.
// Ergebnis zusätzlich: quad = gefundene Kartenecken im Quellbild (für die Texterkennung auf der geraden Karte).
export async function matchImage(src, r, game) {
  const vw = r.vw || src.videoWidth || src.naturalWidth || src.width, vh = r.vh || src.videoHeight || src.naturalHeight || src.height;
  const mx = r.sw * 0.14, my = r.sh * 0.1;
  const ex = Math.max(0, r.sx - mx), ey = Math.max(0, r.sy - my);
  const ew = Math.min(vw, r.sx + r.sw + mx) - ex, eh = Math.min(vh, r.sy + r.sh + my) - ey;
  const sw = SCAN_W, sh = Math.round((SCAN_W * eh) / ew), k = sw / ew;
  if (!hcv) { hcv = document.createElement('canvas'); hctx = hcv.getContext('2d', { willReadFrequently: true }); }
  if (hcv.width !== sw || hcv.height !== sh) { hcv.width = sw; hcv.height = sh; }
  hctx.imageSmoothingQuality = 'high';
  hctx.drawImage(src, ex, ey, ew, eh, 0, 0, sw, sh);
  const px = hctx.getImageData(0, 0, sw, sh).data;
  const inner = [(r.sx - ex) * k, (r.sy - ey) * k, r.sw * k, r.sh * k];
  const games = bildGames(game).filter((g) => { if (bildIdx[g]?.ix) return true; loadBildIndex(g).catch(() => {}); return false; });
  if (!games.length) return null;
  const regions = Object.fromEntries(games.map((g) => [g, bildIdx[g].ix.region || regionOf(g)]));
  let out = {};
  const inWorker = games.filter((g) => wGames.has(g) && bWorkerOk());
  if (inWorker.length) {
    const r = await workerScan({ type: 'scan', games: inWorker, px: new Uint8ClampedArray(px), w: sw, h: sh, inner, regions });
    if (r === false) return null; // Worker beschäftigt oder zu langsam: dieses Bild auslassen, nicht im Vordergrund rechnen
    if (r) out = r;
  }
  const rest = games.filter((g) => !inWorker.includes(g));
  if (rest.length) { const fr = prepareFrame(px, sw, sh, inner); for (const g of rest) out[g] = scanIndex(fr, bildIdx[g].ix, regions[g]); }
  const res = []; let lowTex = null;
  for (const g of games) {
    const ix = bildIdx[g].ix, o = out[g]; const top = o?.top || [];
    if (o?.lowTex) lowTex = { quad: o.quad ? o.quad.map(([x, y]) => [ex + x / k, ey + y / k]) : null };
    const b = top[0]; if (!b) continue;
    const name = ix.names[ix.ni[b.i]];
    const other = top.find((x) => ix.names[ix.ni[x.i]] !== name);
    res.push({ game: g === 'pkenergie' ? 'pokemon' : g, id: ix.ids[b.i], name, d: b.d, gap: other ? other.d - b.d : 64, alts: top.filter((x) => x.i !== b.i && ix.names[ix.ni[x.i]] === name).slice(0, 6).map((x) => ix.ids[x.i]),
      cands: top.slice(0, 10).map((x) => ({ id: ix.ids[x.i], name: ix.names[ix.ni[x.i]], d: x.d })),
      found: !!o.found, quad: o.quad ? o.quad.map(([x, y]) => [ex + x / k, ey + y / k]) : null });
  }
  // nur glatte Karte gefunden: kein Treffer, aber Hinweis für die Texterkennung
  if (!res.length) return lowTex ? { lowTex: true, found: !!lowTex.quad, quad: lowTex.quad, d: 999, gap: 0 } : null;
  if (lowTex) res.forEach((x) => { x.lowTex = true; });
  res.sort((a, b) => a.d - b.d);
  const best = res[0];
  // Vorsprung auch gegenüber den anderen Indizes, aber nur gegen einen anderen Namen (Energie steht in zwei Indizes)
  const other2 = res.slice(1).find((x) => x.name !== best.name); if (other2) best.gap = Math.min(best.gap, other2.d - best.d);
  return best;
}
// Vollständige Kartendaten zu einem Bildtreffer
/* ---------------- Gemeinsame Kartendatenbank (Branch kartendaten, tools/karten-db.mjs) ---------------- */
const KDB = 'https://raw.githubusercontent.com/turbodragune-sketch/karten-app/kartendaten/';
const safeSet = (x) => String(x || 'x').toLowerCase().replace(/[^a-z0-9._-]+/g, '_').slice(0, 60) || 'x';
// Karte direkt aus der Datenbank: eine kleine Datei je Set, einen Tag im Gerät zwischengespeichert
// Namensliste der Datenbank einmal laden und gruppieren (Name -> IDs); danach Suche ganz ohne Netz
const kdbNames = {};
function kdbNameIndex(game) {
  if (!kdbNames[game]) {
    kdbNames[game] = cachedJson(`${KDB}${game}/index.json`, 60000, 864e5).then((d) => {
      if (!d?.names?.length) throw new Error('leer');
      const by = new Map();
      for (const [n, id] of d.names) { const k = norm(n); if (!k) continue; if (!by.has(k)) by.set(k, []); by.get(k).push(id); }
      return { by, keys: [...by.keys()], sets: d.sets || {} };
    });
    kdbNames[game].catch(() => { delete kdbNames[game]; });
  }
  return kdbNames[game];
}
export function preloadKdb(game) { for (const g of (game && game !== 'auto' ? [game] : ['mtg'])) if (['mtg', 'pokemon', 'lorcana'].includes(g)) kdbNameIndex(g).catch(() => {}); }
// Alle Karten-IDs, deren Name (deutsch oder englisch) zu einem gelesenen Namen passt – für Text + Bild
export async function idsForNames(game, names) {
  if (!['mtg', 'pokemon', 'lorcana', 'onepiece'].includes(game)) return null;
  const ix = await kdbNameIndex(game).catch(() => null); if (!ix) return null;
  const hits = new Map();
  for (const n of names) {
    const k = norm(n); if (!k || k.length < 3) continue;
    if (ix.by.has(k)) { hits.set(k, 1); continue; }
    for (const key of ix.keys) { if (Math.abs(key.length - k.length) > 4) continue; const sc = sim(k, key); if (sc >= 0.8 && sc > (hits.get(key) || 0)) hits.set(key, sc); }
  }
  const out = new Map();
  for (const [key, sc] of [...hits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)) for (const id of ix.by.get(key)) if (!out.has(id)) out.set(id, sc);
  return out;
}
// Ersatzsuche ohne Netzabfragen: gelesene Namen gegen die Namensliste, Nummer/Set grenzen den Druck ein
export async function lookupKdb(h, game) {
  const ix = await kdbNameIndex(game).catch(() => null);
  if (!ix) return null;
  const names = [...new Set([...(h.names || []), ...(h.namesAll || [])])].filter((n) => n && n.length >= 3).slice(0, 8);
  if (!names.length) return [];
  const hits = new Map();
  for (const n of names) {
    const k = norm(n); if (!k) continue;
    if (ix.by.has(k)) { hits.set(k, Math.max(hits.get(k) || 0, 1)); continue; }
    // unscharf: nur Namen ähnlicher Länge prüfen (schnell genug für 50.000 Namen)
    for (const key of ix.keys) { if (Math.abs(key.length - k.length) > 4) continue; const sc = sim(k, key); if (sc >= 0.72 && sc > (hits.get(key) || 0)) hits.set(key, sc); }
  }
  const top = [...hits.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const cand = [];
  for (const [key, sc] of top) for (const id of ix.by.get(key)) {
    let s = sc * 0.9;
    const set = game === 'mtg' ? id.split('/')[0] : game === 'pokemon' ? id.slice(0, id.lastIndexOf('-')) : null;
    if (h.setCode && set && set === h.setCode) s += 0.1;
    if (h.number && (id.endsWith('/' + h.number) || id.endsWith('-' + h.number) || id.endsWith('-' + h.number.padStart(3, '0')))) s += 0.12;
    cand.push({ id, s });
  }
  cand.sort((a, b) => b.s - a.s);
  const best = cand.slice(0, h.number || h.setCode ? 6 : 4);
  const full = await Promise.all(best.map((x) => (game === 'mtg' ? kdbCard(game, x.id) : cardFromId(game, x.id)).then((card) => card && { card, score: x.s + 0.1 * overlap(h.text, card.kuenstler) }).catch(() => null)));
  return full.filter(Boolean);
}

export async function kdbCard(game, id) {
  const set = game === 'mtg' ? id.split('/')[0] : game === 'pokemon' ? id.slice(0, id.lastIndexOf('-')) : null;
  if (!set) return null;
  const d = await cachedJson(`${KDB}${game}/${safeSet(set)}.json`, 20000, 864e5);
  const c = d?.cards?.[id]; if (!c) return null;
  return {
    game, gameLabel: GAME_LABELS[game], name: (game === 'pokemon' && c.nd) || c.n, nameEn: c.n, setName: d.set?.name, setCode: set, number: c.num,
    year: d.set?.year || null, rarity: c.r || null, kuenstler: c.a || null, language: null, foil: false, variante: c.v || null,
    image: c.img || null, cmId: c.cm || null, sourceDb: t('p.cardDb'),
  };
}

export async function cardFromId(game, id, lang = 'de') {
  // Pokémon: TCGdex liefert die Cardmarket-Preise mit, daher zuerst dort; Datenbank als Ersatz
  if (game === 'pokemon' || game === 'pokemonjp') return (await fromTcgdex(lang, { id })) || (await fromTcgdex('en', { id })) || (await kdbCard('pokemon', id).catch(() => null));
  if (game === 'mtg') {
    // Magic: alles Nötige (inkl. Cardmarket-ID) steht in der Datenbank -> keine Abfrage bei Scryfall
    const db = await kdbCard('mtg', id).catch(() => null);
    if (db) return db;
    const [set, num] = id.split('/');
    const c = (lang !== 'en' && (await getJson(`https://api.scryfall.com/cards/${encodeURIComponent(set)}/${encodeURIComponent(num)}/${lang}`))) || (await getJson(`https://api.scryfall.com/cards/${encodeURIComponent(set)}/${encodeURIComponent(num)}`));
    return c?.object === 'card' ? fromScryfall(c) : null;
  }
  if (game === 'yugioh') {
    const [cid, img] = id.split(':');
    const c = await getJson('https://db.ygoprodeck.com/api/v7/cardinfo.php?id=' + encodeURIComponent(cid));
    const x = c?.data?.[0]; if (!x) return null;
    const card = fromYgo(x); const im = (x.card_images || []).find((i) => String(i.id) === img); if (im) card.image = im.image_url;
    return card;
  }
  const hp = await dataHelpers(game); const r = hp?.byPid.get(String(id));
  return r ? hp.toCard(r) : null;
}

const LOOKUPS = { pokemon: lookupPokemon, mtg: lookupMtg, lorcana: lookupLorcana };
for (const g of DATA_GAMES) if (!LOOKUPS[g]) LOOKUPS[g] = (h) => lookupPriceData(h, g);
export const SUPPORTED = Object.keys(LOOKUPS);

// Gesamt: Kandidaten sortiert, doppelte entfernt.
export async function findCards(hints, games, only) {
  const tried = [...new Set(games.filter((g) => LOOKUPS[g]))];
  if (!tried.length && !only) tried.push('pokemon', 'mtg', 'lorcana');
  hints = { names: [], codes: [], ...hints };
  // erkannte Kartenarten gleichzeitig durchsuchen (höchstens drei, damit Störtext keine falschen Spiele trifft)
  const res = await Promise.all(tried.slice(0, 3).map((g) => LOOKUPS[g](hints).catch(() => [])));
  let all = res.flat();
  const seen = new Set();
  all = all.sort((a, b) => b.score - a.score).filter((x) => { const k = [x.card.game, x.card.setCode, x.card.number, x.card.name, x.card.language].join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
  return all.filter((x) => x.score >= 0.5).slice(0, 12);
}

// game: fest eingestellte Kartenart oder 'auto'/leer (dann bestimmt die App sie selbst)
export async function recognizeFree(img, { onProgress, onStep, game, sharpen, fast } = {}) {
  onStep?.(t('step.read'));
  const o = fast ? await ocrFast(img, onProgress, sharpen) : await ocr(img, onProgress, sharpen);
  const fixed = game && game !== 'auto' && LOOKUPS[game] ? game : null;
  const det = fixed ? { game: fixed, ranked: [fixed] } : detectGame(o.text);
  const hints = extractHints(o); hints.fast = !!fast;
  onStep?.(det.game ? t('step.game', { g: GAME_LABELS[det.game] || det.game }) : t('step.search'));
  const has = hints.names.length || hints.ygoCode || hints.codes.length;
  const cands = has ? await findCards(hints, det.ranked, !!fixed) : [];
  return { ocrText: o.text, detected: det.game, hints, candidates: cands };
}

export async function searchByName(name, game) {
  const h = { names: [name] };
  return findCards(h, game && LOOKUPS[game] ? [game] : ['pokemon', 'mtg', 'lorcana', 'onepiece'], !!game);
}
