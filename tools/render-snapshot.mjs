#!/usr/bin/env node
// Serves a directory, loads /?snapshot=1 in headless Chromium, waits for
// window.__treeReady === true, and saves a screenshot.
// Usage: node tools/render-snapshot.mjs [--dir site] [--out site/tree.png]
// Built by Eng. Jad Ghantous
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
const dir = path.resolve(arg('dir', path.join(ROOT, 'site')));
const out = path.resolve(arg('out', path.join(dir, 'tree.jpg')));
const extraQuery = arg('query', '');
const scale = Number(arg('scale', '2'));

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.txt': 'text/plain',
};

const server = http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(dir, path.normalize(p));
    if (file !== dir && !file.startsWith(dir + path.sep)) { res.writeHead(403).end(); return; }
    const data = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

let failed = false;
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const context = await browser.newContext({ viewport: { width: Number(arg('width', '1200')), height: Number(arg('height', '700')) }, deviceScaleFactor: scale });
  const page = await context.newPage();
  page.on('pageerror', (e) => { failed = true; console.error(`page error: ${e.message}`); });
  page.on('console', (m) => { if (m.type() === 'error') console.error(`console error: ${m.text()}`); });
  await page.goto(`http://127.0.0.1:${port}/?snapshot=1${extraQuery ? '&' + extraQuery : ''}`, { waitUntil: 'load' });
  // CI runners draw with a software GPU: the full village can take minutes.
  await page.waitForFunction(() => window.__treeReady === true, null, { timeout: 240000 });
  await fs.mkdir(path.dirname(out), { recursive: true });
  await page.screenshot(/\.jpe?g$/i.test(out) ? { path: out, type: 'jpeg', quality: 88, timeout: 240000 } : { path: out, timeout: 240000 });
  console.log(`snapshot written: ${out}`);
} catch (e) {
  failed = true;
  console.error(`render failed: ${e.message}`);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
