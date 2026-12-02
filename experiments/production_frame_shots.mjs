// Каркас боевой витрины на default + naketano (этап 2, после удаления Unishop2): главная целиком
// на компьютере (1440×900) и телефоне (390×844, iPhone 13), страница «Контакты» и карточка товара.
// Проверяет: ответ 200, один H1, телефон и мессенджеры заглушки, нет демо-телефона 123456789,
// нет горизонтальной прокрутки, нет ошибок JS, нет запросов к сторонним хостам.
//
//   NODE_PATH=$(npm root -g) node experiments/production_frame_shots.mjs
//
// Снимки — docs/screenshots/stage-2-production-frame-<страница>-<desktop|mobile>.png (SHOTS=0 — без них).
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/screenshots');
const HOST = process.env.SITE_HOST || 'natyazhnyye-potolki.ru';
const SHOTS = process.env.SHOTS !== '0';
const PAGES = {
  home: { path: '/', full: true },
  contact: { path: '/index.php?route=information/contact', full: false },
  product: { path: '/index.php?route=product/product&product_id=40', full: false },
};
const VIEWS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { ...devices['iPhone 13'], deviceScaleFactor: 2 }, // 2× — снимки легче, текст читается
};

const browser = await chromium.launch();
const problems = [];
const hosts = new Set();
for (const [view, opts] of Object.entries(VIEWS)) {
  const ctx = await browser.newContext({ ...opts, locale: 'ru-RU' });
  ctx.on('request', (r) => { const h = new URL(r.url()).hostname; if (h && h !== HOST) hosts.add(h); });
  ctx.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) problems.push(`${r.status()} ${r.url()}`); });
  for (const [name, { path, full }] of Object.entries(PAGES)) {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(`JS ${view}/${name}: ${e.message}`));
    const resp = await page.goto(`https://${HOST}${path}`, { waitUntil: 'networkidle' });
    const info = await page.evaluate(() => ({
      h1: document.querySelectorAll('h1').length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      phone: !!document.querySelector('a[href="tel:+79969771843"]'),
      tg: !!document.querySelector('a[href="https://t.me/+79969771843"]'),
      wa: !!document.querySelector('a[href="https://wa.me/79969771843"]'),
      demo: /123456789|Ваш магазин|Your Store/.test(document.body.innerText),
    }));
    console.log(`${view}/${name}: ${resp.status()} | ${await page.title()} | H1 ${info.h1} | `
      + `переполнение ${info.overflow}px | tel ${info.phone} tg ${info.tg} wa ${info.wa}`);
    if (resp.status() !== 200) problems.push(`${view}/${name}: ответ ${resp.status()}`);
    if (info.overflow > 0) problems.push(`${view}/${name}: горизонтальная прокрутка ${info.overflow}px`);
    if (!info.phone || !info.tg || !info.wa) problems.push(`${view}/${name}: нет телефона или мессенджеров`);
    if (info.demo) problems.push(`${view}/${name}: на странице данные демо-магазина`);
    if (name === 'home' && info.h1 !== 1) problems.push(`${view}/home: H1 — ${info.h1}`);
    if (SHOTS) await page.screenshot({ path: `${OUT}/stage-2-production-frame-${name}-${view}.png`, fullPage: full });
    await page.close();
  }
  await ctx.close();
}
console.log('сторонние хосты:', [...hosts].join(', ') || 'нет');
if (hosts.size) problems.push(`запросы к сторонним хостам: ${[...hosts].join(', ')}`);
await browser.close();
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log('итог: всё в порядке');
