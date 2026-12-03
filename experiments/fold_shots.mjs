// Снимки первого экрана макетов (без прокрутки) для быстрой проверки глазами.
//   NODE_PATH=$(npm root -g) node experiments/fold_shots.mjs OUTDIR glavnaya,usluga 1440,360 [reduce]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [out = '/tmp/fold', pages = 'glavnaya', widths = '1440,360', motion = 'reduce'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const w of widths.split(',').map(Number)) {
  const mobile = w < 768;
  const ctx = await browser.newContext({ viewport: { width: w, height: mobile ? 780 : 900 }, isMobile: mobile, hasTouch: mobile, reducedMotion: motion });
  for (const p of pages.split(',')) {
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:8765/site/design/maketi/${p}.html`, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/${p}-${w}.png` });
    await page.close();
  }
  await ctx.close();
}
await browser.close();
