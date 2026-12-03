// Ищет элементы, которые вылезают за ширину окна (горизонтальная прокрутка).
//   NODE_PATH=$(npm root -g) node experiments/find_overflow.mjs URL [width]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, w = '360'] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +w, height: 780 }, reducedMotion: 'reduce' });
await p.goto(url, { waitUntil: 'networkidle' });
console.log(await p.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.right > innerWidth + 1 && !el.closest('.table-wrap,.ds-nav')) out.push(`${el.tagName.toLowerCase()}.${el.className} right=${Math.round(r.right)} w=${Math.round(r.width)}`);
  }
  return out.slice(0, 15).join('\n');
}));
await b.close();
