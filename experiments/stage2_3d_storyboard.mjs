// Кадры раскадровки 3D-сцены (этап 2, docs/stage-2/raskadrovka-3d.md) из прототипа examples/ceiling-3d:
// по кадру на каждый из 5 шагов (desktop 1440×900 и mobile 360×740), кадр с карточкой точки
// и кадр 2D-варианта. Прототип — ES-модули, поэтому отдаётся встроенным статическим сервером
// (file:// модули Chromium не грузит). WebGL без видеокарты — программный SwiftShader.
// Заодно проверяет: нет ошибок JS и консоли, нет запросов к другим хостам.
// Запуск: NODE_PATH=$(npm root -g) node experiments/stage2_3d_storyboard.mjs
// Для подбора ракурсов: OUT=/tmp/shots ONLY=desktop — кадры в другую папку, один режим.
// PART=2d — только кадры 2D-варианта (без медленного программного WebGL).
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.OUT ? resolve(process.env.OUT) : resolve(ROOT, 'docs/screenshots');
const MODES = process.env.ONLY ? [process.env.ONLY] : ['desktop', 'mobile'];
const PART = process.env.PART || 'all';
mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

const server = createServer(async (req, res) => {
  let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const path = resolve(ROOT, '.' + pathname);
  if (!path.startsWith(ROOT + sep)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}/examples/ceiling-3d/`;

const config = JSON.parse(await readFile(resolve(ROOT, 'examples/ceiling-3d/scene-config.json'), 'utf8'));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let problems = 0;

async function open(mode, query) {
  const ctx = await browser.newContext(mode === 'desktop'
    ? { viewport: { width: 1440, height: 900 } }
    : { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { problems++; console.log(`  JS error ${mode}: ${e.message}`); });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { problems++; console.log(`  console ${m.type()} ${mode}: ${m.text()}`); } });
  page.on('request', (r) => { if (!r.url().startsWith(base.slice(0, base.indexOf('/examples/'))) && !r.url().startsWith('data:')) { problems++; console.log(`  внешний запрос ${mode}: ${r.url()}`); } });
  await page.goto(base + query, { waitUntil: 'networkidle' });
  await page.waitForSelector('html[data-ready="true"]', { timeout: 180000 });
  return { ctx, page };
}

async function toStep(page, id) {
  // Шаг считается активным, когда его текст в середине экрана; ждём, пока app.mjs отметит шаг
  // (html[data-step]) и камера долетит (html[data-moving] ≠ true). Программный WebGL медленный — запас по времени.
  await page.evaluate((sid) => document.getElementById(`step-${sid}`).scrollIntoView({ block: 'center' }), id);
  if (await page.evaluate(() => document.documentElement.classList.contains('is-2d'))) return;
  await page.waitForFunction((sid) => document.documentElement.dataset.step === sid, id, { timeout: 60000 });
  await page.waitForFunction(() => document.documentElement.dataset.moving !== 'true', null, { timeout: 300000, polling: 500 });
}

for (const mode of PART === '2d' ? [] : MODES) {
  const { ctx, page } = await open(mode, '?mode=3d');
  for (const [i, step] of config.steps.entries()) {
    await toStep(page, step.id);
    const file = resolve(OUT, `stage-2-3d-${i + 1}-${step.id}-${mode}.png`);
    await page.screenshot({ path: file, timeout: 180000 });
    console.log(`ok ${file.slice(ROOT.length + 1)}`);
  }
  // Карточка точки: светильник на шаге 1.
  await toStep(page, config.steps[0].id);
  // Клик по светильнику так, как его делает пользователь (клавиатура/мышь вызывают тот же click).
  const clicked = await page.evaluate(() => {
    const b = document.querySelector('button.hs[data-code="spot"]:not(.is-off)');
    if (!b) return false;
    b.click();
    return true;
  });
  await page.waitForTimeout(400);
  await page.waitForFunction(() => document.documentElement.dataset.moving !== 'true', null, { timeout: 300000, polling: 500 });
  if (clicked && await page.locator('#card:not([hidden])').count()) {
    const file = resolve(OUT, `stage-2-3d-card-${mode}.png`);
    await page.screenshot({ path: file, timeout: 180000 });
    console.log(`ok ${file.slice(ROOT.length + 1)}`);
  } else { problems++; console.log(`  карточка точки spot не открылась (${mode})`); }
  await ctx.close();
}

// 2D-вариант: шаг 4 (парящий потолок) — постер шага с теми же точками вместо 3D.
for (const mode of MODES) {
  const { ctx, page } = await open(mode, '?mode=2d');
  await toStep(page, 'floating');
  // Постеры шагов грузятся лениво (loading="lazy", decoding="async"): ждём, пока те, что на экране,
  // загрузятся и раскодируются, иначе на снимке пустая рамка.
  await page.evaluate(() => Promise.all([...document.querySelectorAll('.flat__img')]
    .filter((img) => { const r = img.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })
    .map((img) => img.decode().catch(() => {}))));
  await page.waitForTimeout(300);
  const file = resolve(OUT, `stage-2-3d-2d-${mode}.png`);
  await page.screenshot({ path: file, timeout: 180000 });
  console.log(`ok ${file.slice(ROOT.length + 1)}`);
  await ctx.close();
}

await browser.close();
server.close();
if (problems) { console.log(`проблем: ${problems}`); process.exit(1); }
