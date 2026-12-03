// Боевой сайт: у пар «фото + блок» (np-split--pair) на главной верх и низ фото совпадают с соседним блоком.
// NODE_PATH=$(npm root -g) node experiments/production_pair_check.mjs [OUT_PREFIX] [URL] [ширины через запятую]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [prefix = '', url = 'https://natyazhnyye-potolki.ru/', widths = '992,1199,1440,1920'] = process.argv.slice(2);
const browser = await chromium.launch();
let bad = 0;
for (const w of widths.split(',').map(Number)) {
  const page = await browser.newPage({ viewport: { width: w, height: 900 }, locale: 'ru-RU' });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.evaluate(() => document.querySelectorAll('img[loading="lazy"]').forEach((i) => { i.loading = 'eager'; }));
  await page.addStyleTag({ content: '.np-header{position:static!important}' });
  await page.waitForLoadState('networkidle');
  for (const id of ['lighting', 'demo3d']) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const r = await page.evaluate((sid) => {
      const pair = document.querySelector(`#${sid} .np-split--pair`);
      if (!pair) return null;
      const img = pair.querySelector('img');
      const other = [...pair.children].find((c) => !c.contains(img));
      const a = img.getBoundingClientRect(); const b = other.getBoundingClientRect();
      return { photo: [Math.round(a.top), Math.round(a.bottom)], block: [Math.round(b.top), Math.round(b.bottom)], loaded: img.complete && img.naturalWidth > 0 };
    }, id);
    const ok = r && Math.abs(r.photo[0] - r.block[0]) <= 1 && Math.abs(r.photo[1] - r.block[1]) <= 1 && r.loaded;
    if (!ok) bad++;
    console.log(`${w} #${id}: ${ok ? 'OK' : 'РАЗЪЕХАЛОСЬ'} ${JSON.stringify(r)}`);
    if (prefix) await page.locator(`#${id}`).screenshot({ path: `${prefix}-${id}-${w}.png` });
  }
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
