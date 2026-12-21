// bildsuche.worker.js – rechnet den Bildabgleich im Hintergrund: Karte im Kamerabild finden, gerade ziehen,
// Fingerabdruck bilden und mit zehntausenden Karten vergleichen. Kamera, Anzeige und Texterkennung bleiben flüssig.
import { search, WORDS } from './bildhash.js';
import { prepareFrame, scanIndex } from './bildscan.js';
const idx = {};
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'load') { idx[m.game] = { hashes: m.hashes, n: m.hashes.length / WORDS, cols: m.cols || null }; return; }
  if (m.type === 'search') { // alte Schnittstelle (nur grobe Suche)
    const ix = idx[m.game];
    self.postMessage({ id: m.id, top: ix ? search(ix, m.qs, m.k) : null });
    return;
  }
  if (m.type === 'scan') {
    try {
      const fr = prepareFrame(m.px, m.w, m.h, m.inner);
      const res = {};
      for (const g of m.games) if (idx[g]) res[g] = scanIndex(fr, idx[g], m.regions[g]);
      self.postMessage({ id: m.id, res, quads: fr.quads.length });
    } catch (err) { self.postMessage({ id: m.id, res: null, err: String(err) }); }
  }
};
