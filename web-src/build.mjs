// Bundles scene.js (three.js + Lenis) into one self-hosted file the site loads with <script defer>.
// Run: npm install && npm run build   (the built file is committed, so this is only needed to change the scene)
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

await build({
  entryPoints: [path.join(here, 'scene.js')],
  outfile: path.join(here, '..', 'frontend', 'assets', 'js', 'scene.bundle.js'),
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  legalComments: 'external', // writes scene.bundle.js.LEGAL.txt with the three.js and Lenis licences
  logLevel: 'info',
});
