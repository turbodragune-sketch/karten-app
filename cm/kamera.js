// kamera.js – Kamera für den Live-Scan.
// Ziel: im Live-Bild fast so scharf lesen wie bei einem Foto.
//  - höchste Auflösung anfordern, Dauer-Autofokus einschalten, Tippen zum Fokussieren
//  - Schärfe und Bewegung jedes Bildes messen und nur das schärfste ruhige Bild lesen
//  - wo der Browser es kann (Android/Chrome), ein echtes Kamera-Foto in voller Auflösung schießen
//  - Taschenlampe, wenn das Gerät eine hat

const CAM_KEY = 'kartenapp.kamera';

export class Kamera {
  constructor(video) { this.video = video; this.stream = null; this.track = null; this.capture = null; this.caps = {}; this.torchOn = false; }

  // Kamera öffnen. Viele Handys haben mehrere Rückkameras; die Weitwinkel-Kamera hat oft KEINEN Autofokus
  // und wird von Browsern gern genommen. Deshalb die Hauptkamera mit Autofokus suchen und merken.
  async start(deviceId) {
    await this.open(deviceId || localStorage.getItem(CAM_KEY) || null);
    if (!deviceId && !localStorage.getItem(CAM_KEY)) {
      const best = await this.findBestBack();
      if (best && best !== this.deviceId) { this.stop(); await this.open(best); }
      if (this.deviceId) try { localStorage.setItem(CAM_KEY, this.deviceId); } catch {}
    }
  }

  async open(deviceId) {
    const base = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } };
    const tries = [
      { ...base, width: { ideal: 3840 }, height: { ideal: 2160 }, frameRate: { ideal: 30 } },
      { ...base, width: { ideal: 1920 }, height: { ideal: 1080 } },
      { ...base },
    ];
    let err;
    for (const video of tries) {
      try { this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false }); break; }
      catch (e) { err = e; if (e?.name === 'NotAllowedError') break; if (e?.name === 'OverconstrainedError' && deviceId) { localStorage.removeItem(CAM_KEY); return this.open(null); } }
    }
    if (!this.stream) throw err || new Error('camera');
    this.track = this.stream.getVideoTracks()[0];
    this.deviceId = this.track.getSettings?.().deviceId || deviceId || null;
    this.caps = this.track.getCapabilities?.() || {};
    this.zoomLevel = 1;
    await this.continuousFocus();
    this.capture = typeof window.ImageCapture === 'function' ? new window.ImageCapture(this.track) : null;
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => {});
  }

  async backCameras() {
    const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    const back = all.filter((d) => /back|rück|rear|environment|hinten/i.test(d.label));
    return back.length ? back : all.filter((d) => !/front|user|vorder/i.test(d.label));
  }

  // Jede Rückkamera kurz prüfen: Autofokus vorhanden? Weitwinkel/Tele meiden. Hauptkamera hat meist Index 0.
  async findBestBack() {
    let list = []; try { list = await this.backCameras(); } catch { return null; }
    if (list.length < 2) return null;
    let best = null, bestScore = -99;
    for (const d of list.slice(0, 5)) {
      let caps = null;
      if (d.deviceId === this.deviceId) caps = this.caps;
      else {
        try { const s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: d.deviceId } }, audio: false }); caps = s.getVideoTracks()[0].getCapabilities?.() || {}; s.getTracks().forEach((t) => t.stop()); } catch { continue; }
      }
      let sc = 0;
      if ((caps.focusMode || []).includes('continuous')) sc += 3;
      if (caps.focusDistance && caps.focusDistance.max > 0) sc += 1;
      if (/wide|ultra|weit|tele|macro|depth|tiefe/i.test(d.label)) sc -= 3;
      if (/\b0\b/.test(d.label)) sc += 1;
      if ((caps.width?.max || 0) >= 3000) sc += 1;
      if (sc > bestScore) { bestScore = sc; best = d.deviceId; }
    }
    return best;
  }

  // Zur nächsten Rückkamera wechseln (falls die gewählte unscharf ist)
  async next() {
    const list = await this.backCameras().catch(() => []);
    if (list.length < 2) return false;
    const i = list.findIndex((d) => d.deviceId === this.deviceId);
    const n = list[(i + 1) % list.length].deviceId;
    this.stop(); await this.open(n);
    try { localStorage.setItem(CAM_KEY, this.deviceId); } catch {}
    return true;
  }

  get hasZoom() { return !!(this.caps.zoom && this.caps.zoom.max >= 1.5); }
  // 2× Zoom: Karte weiter weg halten, dann stellt die Kamera sicher scharf (Nahgrenze des Autofokus)
  async toggleZoom() {
    if (!this.hasZoom) return 1;
    const z = this.zoomLevel > 1 ? Math.max(1, this.caps.zoom.min || 1) : Math.min(2, this.caps.zoom.max);
    try { await this.track.applyConstraints({ advanced: [{ zoom: z }] }); this.zoomLevel = z; } catch {}
    return this.zoomLevel;
  }

  // Bild bleibt unscharf: einmal gezielt in der Mitte scharfstellen
  async refocus() {
    if (!this.track || this._refocusing) return;
    this._refocusing = true;
    await this.focusAt(0.5, 0.5);
    setTimeout(() => (this._refocusing = false), 1800);
  }

  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.track = null; this.capture = null; this.torchOn = false; this.video.srcObject = null; }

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
