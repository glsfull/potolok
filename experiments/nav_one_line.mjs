// Меню шапки в одну строку (замечание заказчика 03.12.2026, п. 1): на каждой ширине — верх и высота
// пунктов меню, высота полосы шапки и горизонтальное переполнение страницы.
// NODE_PATH=$(npm root -g) node experiments/nav_one_line.mjs URL [CSS_FILE] [widths через запятую]
// CSS_FILE — подменить potolki.css локальным файлом (проверка правки до выкладки).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, css = '', widths = '992,1100,1200,1280,1366,1440,1536,1920,2560'] = process.argv.slice(2);
const browser = await chromium.launch();
for (const w of widths.split(',').map(Number)) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } });
  if (css) await page.route(/potolki\.css/, (r) => r.fulfill({ contentType: 'text/css', body: readFileSync(css, 'utf8') }));
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  const r = await page.evaluate(() => {
    const links = [...document.querySelectorAll('.np-nav__list > li > .np-nav__link')].filter((a) => a.offsetParent);
    const rs = links.map((a) => a.getBoundingClientRect());
    const bar = document.querySelector('.np-bar__in')?.getBoundingClientRect();
    return {
      visible: links.length,
      tops: [...new Set(rs.map((x) => Math.round(x.top)))],
      maxH: Math.max(0, ...rs.map((x) => Math.round(x.height))),
      bar: bar && Math.round(bar.height),
      overflow: document.documentElement.scrollWidth - innerWidth,
    };
  });
  console.log(w, JSON.stringify(r));
  await page.close();
}
await browser.close();
