// Снимки логотипа в шапке и подвале боевого сайта (замечание 03.12.2026, п. 15).
// NODE_PATH=$(npm root -g) node experiments/shot_logo_live.mjs OUT_DIR [URL]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const out = process.argv[2] || '/tmp/fin';
const url = process.argv[3] || 'https://natyazhnyye-potolki.ru/';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(url, { waitUntil: 'networkidle' });
for (const [sel, name] of [['.np-logo', 'live-logo'], ['.np-footer__logo', 'live-flogo'], ['.np-header', 'live-header']]) {
  const el = p.locator(sel).first();
  await el.scrollIntoViewIfNeeded();
  await el.screenshot({ path: `${out}/${name}.png` });
  console.log(name, await el.evaluate((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }));
}
await b.close();
