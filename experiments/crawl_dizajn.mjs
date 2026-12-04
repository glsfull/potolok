// Открывает каждую HTML-страницу выкладки /dizajn/ в Chromium и собирает ответы ≥ 400 и упавшие запросы.
// Запуск: выкладка в каталог (см. site/production/tests/dizajn.test.mjs), затем из РОДИТЕЛЯ dizajn/:
//   python3 -m http.server 8766 --bind 127.0.0.1 &  NODE_PATH=$(npm root -g) node experiments/crawl_dizajn.mjs КАТАЛОГ_dizajn
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
import { readdirSync } from 'node:fs';
const dir = process.argv[2];
const base = process.env.BASE || 'http://127.0.0.1:8766/dizajn/';
const pages = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.html')).sort();
const browser = await chromium.launch();
const bad = [];
for (const width of [1440, 360]) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  page.on('response', (r) => { if (r.status() >= 400 && !/\/catalog\/view\/theme\/potolki\/image\/favicon/.test(r.url())) bad.push(`${width} ${page.url()} → ${r.status()} ${r.url()}`); });
  page.on('requestfailed', (r) => { if (!/favicon/.test(r.url()) && !/ERR_ABORTED/.test(r.failure()?.errorText || '')) bad.push(`${width} ${page.url()} → ${r.failure()?.errorText} ${r.url()}`); });
  page.on('pageerror', (e) => bad.push(`${width} ${page.url()} → JS: ${e.message}`));
  for (const p of pages) {
    await page.goto(base + p, { waitUntil: 'load' });
    // /dizajn/index.html уводит на site/design/ (meta refresh) — прокрутка там не нужна
    await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } }).catch(() => {});
    await page.waitForTimeout(300);
  }
  await ctx.close();
}
await browser.close();
for (const b of [...new Set(bad)]) console.log('✗', b);
console.log(bad.length ? `ОШИБОК: ${new Set(bad).size}` : `OK: ${pages.length} страниц × 2 ширины, ошибок загрузки нет`);
process.exit(bad.length ? 1 : 0);
