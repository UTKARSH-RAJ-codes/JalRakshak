import { cp, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const files = [
  'index.html',
  'admin.html',
  'earthquake.html',
  'offline.html',
  'manifest.webmanifest',
  'icons'
];

await rm('www', { recursive: true, force: true });
await mkdir('www', { recursive: true });

for (const file of files) {
  if (!existsSync(file)) continue;
  await cp(file, `www/${file}`, { recursive: true });
}

console.log('Prepared Rakshak mobile web assets in www/.');
