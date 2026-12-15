import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { homePage } from '../src/html.mjs';

// Produce one portable browser document. The Worker still owns /api/* and
// injects the per-request runtime configuration into the placeholder below.
const assetsDir = path.resolve('public/assets');
const assetFiles = await readdir(assetsDir);
const mime = name => ({
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain'
}[path.extname(name).toLowerCase()] || 'application/octet-stream');

const assetMap = {};
for (const name of assetFiles) {
  const bytes = await readFile(path.join(assetsDir, name));
  assetMap[name] = `data:${mime(name)};base64,${bytes.toString('base64')}`;
}

const css = (await readFile('public/style.css', 'utf8'))
  .replace(/url\((['"]?)\/assets\/([^)'"]+)\1\)/g, (_, quote, name) => `url("${assetMap[name] || '/assets/' + name}")`);

const bundled = await build({
  entryPoints: ['public/app.mjs'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  write: false,
  legalComments: 'inline'
});
const js = bundled.outputFiles[0].text;
if (!js || /\bimport\s/.test(js)) throw new Error('Frontend bundle was not fully bundled.');

let html = homePage('en', {})
  .replace('<link rel="stylesheet" href="/style.css">', `<style>\n${css}\n</style>`)
  .replace(/<link rel="preload" href="\/assets\/vt323-latin-400-normal\.woff2"[^>]*>/, '')
  .replace(/<script type="module" src="\/app\.mjs"><\/script>/, `<script>window.__OK_ASSETS__=${JSON.stringify(assetMap)};</script><script type="module">\n${js}\n</script>`);
  // Keep the valid default runtime JSON emitted by homePage(). The Worker
  // replaces its contents at request time with deployment-specific settings.

// Inline the remaining literal references in the initial document (icons,
// touch icons, and metadata). Runtime-created images use __OK_ASSETS__ above.
html = html.replace(/\/assets\/([A-Za-z0-9._-]+)/g, (match, name) => assetMap[name] || match);
const runtimeMatch = html.match(/<script id="runtime-config" type="application\/json">([\s\S]*?)<\/script>/);
if (!runtimeMatch) throw new Error('Generated page is missing runtime configuration.');
try { JSON.parse(runtimeMatch[1]); } catch { throw new Error('Generated page has invalid runtime configuration JSON.'); }
const externalAssets = ['src="/app.mjs"', 'href="/style.css"', 'src="/assets/', 'href="/assets/'].some(reference => html.includes(reference));
if (html.includes('__OPENKRILLION_RUNTIME_CONFIG__') || externalAssets || !html.includes('window.__OK_ASSETS__=') || !html.includes('<style>')) throw new Error('Generated page is not self-contained.');
await writeFile('public/index.html', html);
console.log(`Generated public/index.html (${Buffer.byteLength(html)} bytes, ${Object.keys(assetMap).length} embedded assets).`);
