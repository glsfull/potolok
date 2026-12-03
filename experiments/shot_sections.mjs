// Снимки отдельных блоков страницы (надёжнее длинного снимка: в нём Chromium иногда теряет картинки).
// NODE_PATH=$(npm root -g) node experiments/shot_sections.mjs URL OUT_PREFIX WIDTH "#sel1,#sel2,..."
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, prefix, w = '1440', sels = ''] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: 900 }, locale: 'ru-RU' });
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
await page.evaluate(() => document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; }));
await page.waitForLoadState('networkidle');
// Липкая шапка не должна перекрывать блоки на снимках.
await page.addStyleTag({ content: '.np-header{position:static!important}' });
for (const [n, sel] of sels.split(',').filter(Boolean).entries()) {
  const el = page.locator(sel).first();
  await el.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await el.screenshot({ path: `${prefix}-${n + 1}.png` });
  console.log(`${prefix}-${n + 1}.png`, sel);
}
await browser.close();
