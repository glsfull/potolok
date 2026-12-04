// ТЗ Q20: «не больше одной шутки на экран, в шапке и формах — без шуток».
// Меряет расстояние между соседними шутками (.joke) по вертикали на 1440×900 и 360×780 во всех макетах.
//   NODE_PATH=$(npm root -g) node experiments/check_jokes_per_screen.mjs [http://127.0.0.1:8765/site/design/maketi/]
import { createRequire } from 'node:module';
import { readdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const BASE = process.argv[2] || 'http://127.0.0.1:8765/site/design/maketi/';
const pages = readdirSync(new URL('../site/design/maketi/', import.meta.url)).filter((f) => f.endsWith('.html') && f !== 'index.html');
const browser = await chromium.launch();
let bad = 0;
for (const [w, h] of [[1440, 900], [360, 780]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
  for (const f of pages) {
    const page = await ctx.newPage();
    await page.goto(BASE + f, { waitUntil: 'load' });
    const r = await page.evaluate(() => [...document.querySelectorAll('.joke')].map((el) => ({
      n: el.dataset.joke, y: Math.round(el.getBoundingClientRect().top + scrollY),
      inHeader: !!el.closest('header'), inForm: !!el.closest('form'),
    })));
    const gaps = r.slice(1).map((j, i) => j.y - r[i].y);
    const tooClose = gaps.filter((g) => g < h).length;
    const wrongPlace = r.filter((j) => j.inHeader || j.inForm).length;
    if (tooClose || wrongPlace) bad++;
    if (r.length) console.log(`${w} ${f}: шуток ${r.length}, мин. расстояние ${gaps.length ? Math.min(...gaps) : '—'} px (экран ${h})${tooClose ? ' ← ДВЕ НА ЭКРАН' : ''}${wrongPlace ? ' ← В ШАПКЕ/ФОРМЕ' : ''}`);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
console.log(bad ? `нарушений: ${bad}` : 'ok: не больше одной шутки на экран, в шапке и формах шуток нет');
process.exit(bad ? 1 : 0);
