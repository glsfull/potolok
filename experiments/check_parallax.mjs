// Проверка M9: сдвиг слоя фото первого экрана при прокрутке ≤ 10 % высоты рамки, без движения при reduced-motion.
//   NODE_PATH=$(npm root -g) node experiments/check_parallax.mjs [URL]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const url = process.argv[2] || 'http://127.0.0.1:8765/site/design/maketi/glavnaya.html';
const browser = await chromium.launch();
for (const reducedMotion of ['no-preference', 'reduce']) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
  await page.goto(url, { waitUntil: 'networkidle' });
  const rows = [];
  for (const y of [0, 200, 400, 600]) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(80);
    rows.push(await page.evaluate(() => {
      const el = document.querySelector('.hero .ph-hero.has-img');
      const h = el.getBoundingClientRect().height;
      const t = getComputedStyle(el, '::before').transform;
      const ty = t === 'none' ? 0 : Number(t.split(',')[5].replace(')', ''));
      return { scroll: scrollY, shift: ty, max: +(h * 0.1).toFixed(1) };
    }));
  }
  console.log(reducedMotion, JSON.stringify(rows));
  await page.close();
}
await browser.close();
