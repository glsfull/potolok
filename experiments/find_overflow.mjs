// Находит элементы, вылезающие за ширину экрана на телефоне (390px). Запуск:
// NODE_PATH=$(npm root -g) node experiments/find_overflow.mjs URL...
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
for (const url of process.argv.slice(2)) {
  await page.goto(url, { waitUntil: 'load' });
  const res = await page.evaluate(() => {
    const W = document.documentElement.clientWidth;
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect();
      if (r.right > W + 1) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} right=${Math.round(r.right)} w=${Math.round(r.width)} ${(el.textContent || '').trim().slice(0, 40)}`);
    }
    return out.slice(0, 15);
  });
  console.log(url, '\n ', res.join('\n  '));
}
await browser.close();
