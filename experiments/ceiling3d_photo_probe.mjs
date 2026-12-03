// Фото-режим 3D-сцены: клики (список «Ещё», карточка точки, фактуры, ссылка на 3D-схему узла) и плавность
// прокрутки — длительность кадров при прокрутке через всю сцену в фото-режиме и в 3D (?mode=3d).
//
//   NODE_PATH=$(npm root -g) node experiments/ceiling3d_photo_probe.mjs URL
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const url = process.argv[2] || 'http://127.0.0.1:8765/ceiling-3d/';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const open = async (u) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(u, { waitUntil: 'networkidle' });
  await page.waitForSelector('html[data-ready="true"]', { timeout: 180000 });
  return page;
};
const toStep = (page, k) => page.evaluate((k) => {
  const s = document.getElementById('ceiling3d');
  scrollTo({ top: s.offsetTop + ((s.offsetHeight - innerHeight) * (k + 0.5)) / 5, behavior: 'instant' });
}, k);

// 1. Клики в фото-режиме.
const page = await open(url);
console.log('режим:', await page.evaluate(() => document.documentElement.dataset.mode));
await toStep(page, 0);
await page.waitForFunction(() => document.documentElement.dataset.step === 'room');
await page.click('#step-room .step__more summary');
await page.click('#step-room .step__chips button[data-code="chandelier"]');
console.log('карточка из списка «Ещё»:', await page.textContent('#cardTitle'), '|', await page.textContent('#cardPrice'));
await page.click('#cardClose');
await page.waitForTimeout(800);
await page.click('.ph.is-active .hs[data-code="spot"] .ring');
console.log('карточка точки на фото:', await page.textContent('#cardTitle'));
await page.click('#cardClose');
await toStep(page, 1);
await page.waitForFunction(() => document.documentElement.dataset.step === 'canvas');
await page.waitForTimeout(900);
await page.click('#textures button[data-texture="glossy"]');
console.log('фактура:', await page.evaluate(() => [document.querySelector('.c3d__swatch img').getAttribute('src'), document.querySelector('.c3d__swatch figcaption').textContent, document.getElementById('texturePrice').textContent].join(' | ')));
await toStep(page, 2);
await page.waitForFunction(() => document.documentElement.dataset.step === 'baguette');
await page.waitForTimeout(900);
const href = await page.getAttribute('#step-baguette .step__scheme', 'href');
console.log('ссылка на схему:', href);
console.log('цели Метрики:', await page.evaluate(() => window.__ceiling3dEvents.map((e) => e.goal + (e.params?.code ? ':' + e.params.code : '')).join(', ')));

// 2. Ссылка на 3D-схему открывает 3D на нужном шаге.
const p3 = await open(new URL(href, url).href);
console.log('3D по ссылке: шаг', await p3.evaluate(() => document.documentElement.dataset.step), '| canvas', await p3.evaluate(() => document.querySelectorAll('#viewport canvas').length));
await p3.close();

// 3. Плавность прокрутки: колесо мыши через всю сцену, длительность кадров по requestAnimationFrame.
async function frames(u) {
  const pg = await open(u);
  await pg.evaluate(() => scrollTo(0, document.getElementById('ceiling3d').offsetTop));
  await pg.waitForTimeout(1500);
  await pg.evaluate(() => {
    window.__f = [];
    let last = performance.now();
    const tick = (t) => { window.__f.push(t - last); last = t; if (window.__f.length < 100000) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  for (let i = 0; i < 40; i++) { await pg.mouse.wheel(0, 110); await pg.waitForTimeout(50); }
  const f = await pg.evaluate(() => window.__f.slice(1));
  await pg.close();
  f.sort((a, b) => a - b);
  const q = (x) => f[Math.min(f.length - 1, Math.floor(f.length * x))].toFixed(1);
  return `кадров ${f.length}, медиана ${q(0.5)} мс, 95-й перцентиль ${q(0.95)} мс, худший ${q(1)} мс, дольше 50 мс: ${f.filter((x) => x > 50).length}`;
}
console.log('прокрутка, фото:', await frames(url));
console.log('прокрутка, 3D (программный WebGL):', await frames(`${url}?mode=3d`));
await browser.close();
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
