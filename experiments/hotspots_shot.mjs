// Снимок фото-режима сцены examples/ceiling-3d (шаг 1) — точки в цветах бренда (F3 п. 4, стиль 3D).
//   NODE_PATH=$(npm root -g) node experiments/hotspots_shot.mjs [http://127.0.0.1:8765/examples/ceiling-3d/] [OUT.png]
// Сервер: python3 -m http.server 8765 --bind 127.0.0.1 из корня репозитория.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const URL = process.argv[2] || 'http://127.0.0.1:8765/examples/ceiling-3d/';
const OUT = process.argv[3] || 'docs/screenshots/stage-3-3d-stil-tochki.png';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const box = await page.locator('.c3d, #c3d, [data-c3d]').first().boundingBox().catch(() => null);
if (box) await page.evaluate((y) => scrollTo(0, y + scrollY), box.y);
await page.waitForTimeout(1200);
const spots = await page.evaluate(() => [...document.querySelectorAll('.hs')].filter((e) => e.offsetParent).map((e) => [e.className, getComputedStyle(e.querySelector('.ring') || e).backgroundColor]));
await page.screenshot({ path: OUT });
console.log(OUT, JSON.stringify(spots), errors.length ? 'ОШИБКИ: ' + errors.join('; ') : 'ok');
await browser.close();
