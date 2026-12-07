// kamera.js – Kamera für den Live-Scan.
// Ziel: im Live-Bild fast so scharf lesen wie bei einem Foto.
//  - höchste Auflösung anfordern, Dauer-Autofokus einschalten, Tippen zum Fokussieren
//  - Schärfe und Bewegung jedes Bildes messen und nur das schärfste ruhige Bild lesen
//  - wo der Browser es kann (Android/Chrome), ein echtes Kamera-Foto in voller Auflösung schießen
//  - Taschenlampe, wenn das Gerät eine hat

export class Kamera {
  constructor(video) { this.video = video; this.stream = null; this.track = null; this.capture = null; this.caps = {}; this.torchOn = false; }

  async start() {
    const tries = [
      { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } },
      { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      { facingMode: { ideal: 'environment' } },
    ];
    let err;
    for (const video of tries) {
      try { this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false }); break; } catch (e) { err = e; if (e?.name === 'NotAllowedError') break; }
    }
    if (!this.stream) throw err || new Error('camera');
    this.track = this.stream.getVideoTracks()[0];
    this.caps = this.track.getCapabilities?.() || {};
    await this.continuousFocus();
    this.capture = typeof window.ImageCapture === 'function' ? new window.ImageCapture(this.track) : null;
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => {});
  }

  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.track = null; this.capture = null; this.torchOn = false; }

  get hasTorch() { return !!this.caps.torch; }
  async torch(on) {
    if (!this.hasTorch) return false;
    try { await this.track.applyConstraints({ advanced: [{ torch: !!on }] }); this.torchOn = !!on; } catch { this.torchOn = false; }
    return this.torchOn;
  }

  async continuousFocus() {
    const adv = {};
    if ((this.caps.focusMode || []).includes('continuous')) adv.focusMode = 'continuous';
    if ((this.caps.exposureMode || []).includes('continuous')) adv.exposureMode = 'continuous';
    if ((this.caps.whiteBalanceMode || []).includes('continuous')) adv.whiteBalanceMode = 'continuous';
    if (Object.keys(adv).length) await this.track.applyConstraints({ advanced: [adv] }).catch(() => {});
  }

  // x, y: 0..1 im Videobild
  async focusAt(x, y) {
    if (!this.track) return;
    const adv = { pointsOfInterest: [{ x, y }] };
    if ((this.caps.focusMode || []).includes('single-shot')) adv.focusMode = 'single-shot';
    await this.track.applyConstraints({ advanced: [adv] }).catch(() => {});
    setTimeout(() => this.continuousFocus(), 1500);
  }

  // Echtes Foto in voller Sensorauflösung (Android/Chrome). Sonst null.
  async photo() {
    if (!this.capture) return null;
    try {
      const opts = {};
      try { const pc = await this.capture.getPhotoCapabilities(); if ((pc.fillLightMode || []).includes('off') && !this.torchOn) opts.fillLightMode = 'off'; } catch {}
      const blob = await this.capture.takePhoto(opts);
      const url = URL.createObjectURL(blob);
      try { const img = new Image(); img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 2000); }
    } catch { this.capture = null; return null; } // Gerät kann es nicht: nicht erneut versuchen
  }
}

// Kleines Graustufenbild eines Bereichs (für Schärfe und Bewegung), sx..: Quellkoordinaten
const probe = document.createElement('canvas'); probe.width = 160; probe.height = 224;
const pctx = probe.getContext('2d', { willReadFrequently: true });
export function sample(src, sx, sy, sw, sh) {
  pctx.drawImage(src, sx, sy, sw, sh, 0, 0, probe.width, probe.height);
  const d = pctx.getImageData(0, 0, probe.width, probe.height).data;
  const g = new Float32Array(probe.width * probe.height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return g;
}
// Varianz des Laplace-Operators: hoch = scharf
export function sharpness(g, w = probe.width, h = probe.height) {
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
    s += l; s2 += l * l; n++;
  }
  const m = s / n; return s2 / n - m * m;
}
// mittlere Helligkeitsänderung zum vorigen Bild: hoch = Bewegung
export function motion(a, b) {
  if (!a || !b || a.length !== b.length) return 255;
  let s = 0; for (let i = 0; i < a.length; i += 3) s += Math.abs(a[i] - b[i]);
  return s / (a.length / 3);
}
