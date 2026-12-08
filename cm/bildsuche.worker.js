// bildsuche.worker.js – rechnet die grobe Bildsuche (Vergleich mit zehntausenden Karten) im Hintergrund,
// damit Kamera, Anzeige und Texterkennung am Handy flüssig bleiben.
import { search, WORDS } from './bildhash.js';
const idx = {};
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'load') { idx[m.game] = { hashes: m.hashes, n: m.hashes.length / WORDS }; return; }
  if (m.type === 'search') {
    const ix = idx[m.game];
    self.postMessage({ id: m.id, top: ix ? search(ix, m.qs, m.k) : null });
  }
};
