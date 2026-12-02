// Витрина боевого сайта глазами покупателя: главная и карточка на телефоне (390×844) и список
// сторонних хостов, к которым обращается страница (критерий 6 ТЗ 2.2.2 — без зарубежных CDN).
//
//   NODE_PATH=$(npm root -g) SHOT_TAG=naketano node experiments/production_storefront_shots.mjs
//
// Снимки — docs/screenshots/stage-2-production-<SHOT_TAG>-mobile-*.png (SHOTS=0 — без снимков).
// Падает (код 1) при ответах 5xx, ошибках JS или запросах к сторонним хостам. Пароли не нужны.
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/screenshots');
const HOST = process.env.SITE_HOST || 'natyazhnyye-potolki.ru';
const TAG = process.env.SHOT_TAG || 'live';
const SHOTS = process.env.SHOTS !== '0';
const PAGES = { home: '/', product: '/index.php?route=product/product&path=57&product_id=49' };

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'ru-RU' });
const hosts = new Set();
const problems = [];
ctx.on('request', (r) => { const h = new URL(r.url()).hostname; if (h && h !== HOST) hosts.add(h); });
ctx.on('response', (r) => { if (r.status() >= 500) problems.push(`${r.status()} ${r.url()}`); });
for (const [name, path] of Object.entries(PAGES)) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`JS ${name}: ${e.message}`));
  const resp = await page.goto(`https://${HOST}${path}`, { waitUntil: 'networkidle' });
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  console.log(`${name}: ${resp.status()} | ${await page.title()} | шрифт ${font}`);
  // Почта магазина в шапке и подвале не попадает в снимок.
  await page.evaluate(() => {
    const re = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) if (re.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, '•••@•••');
    document.querySelectorAll('a[href^="mailto:"]').forEach((a) => a.setAttribute('href', 'mailto:'));
  });
  if (SHOTS) await page.screenshot({ path: `${OUT}/stage-2-production-${TAG}-mobile-${name}.png`, fullPage: false });
  await page.close();
}
console.log('сторонние хосты:', [...hosts].join(', ') || 'нет');
if (hosts.size) problems.push(`запросы к сторонним хостам: ${[...hosts].join(', ')}`);
await browser.close();
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('итог: всё в порядке');
