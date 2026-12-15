// Kopiert die Web-App aus ../cm nach www/ (Inhalt der Android-App). Ein Code für Web und App.
import { cp, rm, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const www = join(here, 'www');
await rm(www, { recursive: true, force: true });
await mkdir(www, { recursive: true });
await cp(join(here, '..', 'cm'), www, { recursive: true, filter: (p) => !/\.test\.mjs$|README\.md$/.test(p) });
console.log('www/ aus cm/ erstellt');
