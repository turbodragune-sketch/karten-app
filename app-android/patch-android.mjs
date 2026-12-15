// Ergänzt im erzeugten Android-Projekt die Kamera-Berechtigung (für den Live-Scan im WebView).
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const f = join(dirname(fileURLToPath(import.meta.url)), 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
let x = await readFile(f, 'utf8');
const perms = ['android.permission.CAMERA', 'android.permission.INTERNET'];
for (const p of perms) if (!x.includes(p)) x = x.replace('</manifest>', `    <uses-permission android:name="${p}" />\n</manifest>`);
if (!x.includes('android.hardware.camera')) x = x.replace('</manifest>', '    <uses-feature android:name="android.hardware.camera" android:required="false" />\n</manifest>');
await writeFile(f, x);
console.log('AndroidManifest: Kamera-Berechtigung gesetzt');
