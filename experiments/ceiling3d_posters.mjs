// Постеры шагов 3D-сцены для 2D-варианта и заставки: examples/ceiling-3d/posters/<шаг>.webp (1280×800).
// Каждый постер снимается с той же Three.js-сцены (страница ?poster=<шаг>), без сдвига кадра, — точки 2D-варианта
// проецируются на него той же формулой (scene.mjs → stepCamera + projectPoint). WebGL — программный SwiftShader.
// Запуск: NODE_PATH=$(npm root -g) node experiments/ceiling3d_posters.mjs [шаги через запятую]
// CHECK=/tmp/2d — дополнительно снять 2D-вариант (постер + точки) каждого шага в эту папку для проверки глазами.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = resolve(ROOT, 'examples/ceiling-3d/posters');
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

const server = createServer(async (req, res) => {
  let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const path = resolve(ROOT, '.' + pathname);
  if (!path.startsWith(ROOT + sep)) { res.writeHead(403).end(); return; }
  try {
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(await readFile(path));
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const base = `${origin}/examples/ceiling-3d/`;

const config = JSON.parse(await readFile(resolve(ROOT, 'examples/ceiling-3d/scene-config.json'), 'utf8'));
const only = process.argv[2] ? process.argv[2].split(',') : config.steps.map((s) => s.id);
await mkdir(DIR, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let problems = 0;

async function open(query, viewport = { width: 1280, height: 800 }) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (e) => { problems++; console.log(`  JS error: ${e.message}`); });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { problems++; console.log(`  console ${m.type()}: ${m.text()}`); } });
  page.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) { problems++; console.log(`  внешний запрос: ${r.url()}`); } });
  await page.goto(base + query);
  await page.waitForSelector('html[data-ready="true"]', { timeout: 180000 });
  return page;
}

for (const id of only) {
  const t = Date.now();
  const page = await open(`?poster=${id}`);
  const url = await page.evaluate(() => window.__poster);
  await page.close();
  if (!url?.startsWith('data:image/webp;base64,')) { problems++; console.log(`  постер ${id} не получен`); continue; }
  const file = resolve(DIR, `${id}.webp`);
  await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  console.log(`ok ${file.slice(ROOT.length + 1)} (${Math.round((Date.now() - t) / 1000)} с)`);
}

if (process.env.CHECK) {
  const out = resolve(process.env.CHECK);
  await mkdir(out, { recursive: true });
  const page = await open('?mode=2d', { width: 1440, height: 900 });
  for (const id of only) {
    const fig = page.locator(`#step-${id} figure.flat`);
    await fig.scrollIntoViewIfNeeded();
    await page.waitForFunction((s) => document.querySelector(`#step-${s} img.flat__img`).complete, id);
    await fig.screenshot({ path: resolve(out, `2d-${id}.png`) });
    console.log(`ok ${out}/2d-${id}.png`);
  }
  await page.close();
}

await browser.close();
server.close();
if (problems) { console.log(`проблем: ${problems}`); process.exit(1); }
