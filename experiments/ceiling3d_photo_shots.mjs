// Фото-режим 3D-сцены (examples/ceiling-3d, по умолчанию): снимок каждого шага на компьютере и телефоне,
// проверка — фото загружены, на каждом шаге есть точки в кадре, нет ошибок JS.
//
//   NODE_PATH=$(npm root -g) node experiments/ceiling3d_photo_shots.mjs URL OUT_PREFIX [ширина] [высота]
//   URL — например http://127.0.0.1:8765/ceiling-3d/ или https://natyazhnyye-potolki.ru/prototip/3d/ceiling-3d/
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [url, out, w = '1440', h = '900'] = process.argv.slice(2);
const mobile = Number(w) <= 760;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForSelector('html[data-ready="true"]');
const steps = await page.$$eval('.step', (a) => a.map((n) => n.dataset.step));
for (const [k, id] of steps.entries()) {
  await page.evaluate(([k, n]) => {
    const s = document.getElementById('ceiling3d');
    scrollTo({ top: s.offsetTop + ((s.offsetHeight - innerHeight) * (k + 0.5)) / n, behavior: 'instant' });
  }, [k, steps.length]);
  await page.waitForFunction((id) => document.documentElement.dataset.step === id, id);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1400); // переход между фото — .7–1.2 с
  const info = await page.evaluate((id) => {
    const layer = document.querySelector(`.ph[data-step="${id}"]`);
    const img = layer.querySelector('.ph__img');
    const on = [...layer.querySelectorAll('.hs:not(.is-off)')].map((b) => b.dataset.code);
    const more = document.querySelector(`#step-${id} .step__more`);
    return { loaded: img.complete && img.naturalWidth > 0, on, more: more.hidden ? 0 : more.querySelectorAll('li').length };
  }, id);
  console.log(`${id}: фото ${info.loaded ? 'загружено' : 'НЕ ЗАГРУЖЕНО'}; точки на фото: ${info.on.join(', ') || 'нет'}; в списке «Ещё»: ${info.more}`);
  if (!info.loaded) errors.push(`${id}: фото не загружено`);
  if (!info.on.length) errors.push(`${id}: нет точек в кадре`);
  await page.screenshot({ path: `${out}-${id}.png` });
}
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('итог: всё в порядке');
