// Снимки логотипа: заглушка, прототип, CRM (локальные файлы) — для сравнения (замечание 03.12.2026, п. 15).
// NODE_PATH=$(npm root -g) node experiments/shot_logo.mjs OUT_DIR [URL_ЗАГЛУШКИ]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
import { resolve } from 'node:path';
const out = process.argv[2] || '/tmp/fin';
const stub = process.argv[3];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
const shot = async (url, sel, name) => {
  await p.goto(url); await p.waitForTimeout(300);
  await p.locator(sel).first().screenshot({ path: `${out}/${name}.png` });
  console.log(name, await p.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }));
};
const proto = 'file://' + resolve('site/prototypes/glavnaya.html');
await shot(proto, '.site-header .logo', 'proto-logo');
await shot(proto, '.logo-footer', 'proto-flogo');
await shot('file://' + resolve('site/prototypes/crm/index.html'), '.brand', 'crm-brand');
if (stub) await shot(stub, '.logo', 'stub-logo2');
await b.close();
