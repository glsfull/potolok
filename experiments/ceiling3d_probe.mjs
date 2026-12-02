// Быстрая проверка 3D-сцены examples/ceiling-3d в Chromium (SwiftShader): время кадра, ошибки, кадр шага.
// Сервер должен быть запущен: python3 -m http.server 8765 --bind 127.0.0.1 (из корня репозитория).
// Запуск: NODE_PATH=$(npm root -g) node experiments/ceiling3d_probe.mjs [шаги через запятую] [desktop|mobile] [папка] [query]
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const [steps = 'room', mode = 'desktop', dir = '/tmp/probe', query = '?mode=3d'] = process.argv.slice(2);
(await import('node:fs')).mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext(mode === 'desktop' ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => console.log('console', m.type(), m.text()));
page.on('request', (r) => { if (!r.url().startsWith('http://127.0.0.1:8765/')) console.log('EXTERNAL', r.url()); });
const t0 = Date.now();
await page.goto(`http://127.0.0.1:8765/examples/ceiling-3d/${query}`);
await page.waitForSelector('html[data-ready="true"]', { timeout: 90000 });
console.log('ready ms', Date.now() - t0);
for (const step of steps.split(',')) {
  await page.evaluate((s) => document.getElementById(`step-${s}`).scrollIntoView({ block: 'center' }), step);
  await page.waitForFunction((s) => document.documentElement.dataset.step === s, step, { timeout: 60000, polling: 200 });
  await page.waitForFunction(() => document.documentElement.dataset.moving !== 'true', null, { timeout: 300000, polling: 500 });
  const ts = Date.now();
  await page.screenshot({ path: `${dir}/${step}-${mode}.png`, timeout: 180000 });
  console.log(step, 'ms', Date.now() - t0, 'screenshot ms', Date.now() - ts);
  console.log('  hotspots', await page.$$eval('.hs:not(.is-off)', (b) => b.map((x) => x.dataset.code).join(' ')));
}
await browser.close();
