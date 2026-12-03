// Сетки на компьютере: где стоят ячейки .np-split / .np-hero__grid и сколько ячеек даёт CSS
// (задача #9, 03.12.2026: «блоки разъехались» — пустая ячейка слева, контент уезжает вниз).
// NODE_PATH=$(npm root -g) node experiments/grid_cells.mjs URL [width=1920]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, w = '1920'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: 1000 }, locale: 'ru-RU' });
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
const res = await page.evaluate(() => [...document.querySelectorAll('.np-split, .np-hero__grid, .np-page__grid, .np-calc')].map((g) => {
  const cs = getComputedStyle(g);
  const before = getComputedStyle(g, '::before');
  const after = getComputedStyle(g, '::after');
  return {
    sel: g.className, sec: g.closest('section')?.id || g.closest('section')?.className,
    cols: cs.gridTemplateColumns, rows: cs.gridTemplateRows,
    before: before.content + '/' + before.display, after: after.content + '/' + after.display,
    kids: [...g.children].map((k) => { const r = k.getBoundingClientRect(); return `${k.tagName.toLowerCase()}.${k.className.split(' ')[0]} x=${Math.round(r.x)} y=${Math.round(r.y + scrollY)} w=${Math.round(r.width)} h=${Math.round(r.height)}`; }),
  };
}));
console.log(JSON.stringify(res, null, 1));
await browser.close();
