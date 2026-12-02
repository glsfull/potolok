// Прототипы этапа 2 на боевом домене (/prototip/, выкладывает site/production/prototypes.sh):
// каждая страница из оглавлений открывается (200), без ошибок JS и без запросов к сторонним хостам;
// 3D-сцена рисует комнату (canvas WebGL; без WebGL — 2D-вариант на постерах). Снимок 3D-сцены — docs/screenshots/stage-2-production-3d.png.
//
//   NODE_PATH=$(npm root -g) node experiments/production_prototypes_check.mjs
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/screenshots');
const HOST = process.env.SITE_HOST || 'natyazhnyye-potolki.ru';
const BASE = `https://${HOST}/prototip/`;

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ru-RU' });
const problems = [];
const hosts = new Set();
ctx.on('request', (r) => { const h = new URL(r.url()).hostname; if (h !== HOST) hosts.add(h); });
ctx.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) problems.push(`${r.status()} ${r.url()}`); });

async function open(url) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`JS ${url}: ${e.message}`));
  const resp = await page.goto(url, { waitUntil: 'networkidle' });
  if (resp.status() !== 200) problems.push(`${url}: ${resp.status()}`);
  const robots = resp.headers()['x-robots-tag'];
  if (!/noindex/.test(robots || '')) problems.push(`${url}: нет X-Robots-Tag noindex`);
  return page;
}
const seen = new Set();
for (const index of [BASE, `${BASE}crm/`]) {
  const page = await open(index);
  const links = await page.$$eval('a[href$=".html"]', (as) => as.map((a) => a.href));
  await page.close();
  for (const url of links) {
    if (seen.has(url) || !url.startsWith(BASE)) continue;
    seen.add(url);
    const p = await open(url);
    console.log(`${(await p.title()).slice(0, 70)} — ${url.slice(BASE.length)}`);
    await p.close();
  }
}
const scene = await open(`${BASE}3d/ceiling-3d/?mode=3d`);
// Программный WebGL (SwiftShader) медленный: ждём готовности сцены и остановки камеры.
await scene.waitForSelector('html[data-ready="true"]', { timeout: 180000 });
const s = await scene.evaluate(() => ({ canvas: document.querySelectorAll('#viewport canvas').length, hotspots: document.querySelectorAll('button.hs').length, title: document.title }));
console.log(`3D: ${s.title} | canvas ${s.canvas} | точек ${s.hotspots}`);
if (!s.canvas) problems.push('3D-сцена ничего не нарисовала');
await scene.mouse.wheel(0, 1300);
await scene.waitForFunction(() => document.documentElement.dataset.moving !== 'true', null, { timeout: 300000, polling: 500 });
if (process.env.SHOTS !== '0') await scene.screenshot({ path: `${OUT}/stage-2-production-3d.png`, timeout: 180000 });
console.log(`страниц прототипа: ${seen.size}; сторонние хосты: ${[...hosts].join(', ') || 'нет'}`);
if (hosts.size) problems.push(`сторонние хосты: ${[...hosts].join(', ')}`);
await browser.close();
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('итог: всё в порядке');
