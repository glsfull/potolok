// Кадры раскадровки 3D-сцены (этап 2, docs/stage-2/raskadrovka-3d.md) из прототипа examples/ceiling-3d:
// по кадру на каждый из 5 шагов (desktop 1440×900 и mobile 360×740), кадр с карточкой точки
// и кадр 2D-варианта. Прототип — ES-модули, поэтому отдаётся встроенным статическим сервером
// (file:// модули Chromium не грузит).
// Запуск: NODE_PATH=$(npm root -g) node experiments/stage2_3d_storyboard.mjs
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { resolve, dirname, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'docs/screenshots');
mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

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
const browser = await chromium.launch();
let problems = 0;

async function open(mode, query) {
  const ctx = await browser.newContext(mode === 'desktop'
    ? { viewport: { width: 1440, height: 900 } }
    : { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { problems++; console.log(`  JS error ${mode}: ${e.message}`); });
  await page.goto(base + query, { waitUntil: 'networkidle' });
  await page.waitForSelector('html[data-ready="true"]');
  return { ctx, page };
}

async function toStep(page, id) {
  // Шаг считается активным, когда его текст в середине экрана; ждём завершения перехода камеры.
  await page.evaluate((sid) => document.getElementById(`step-${sid}`).scrollIntoView({ block: 'center' }), id);
  await page.waitForTimeout(900);
}

for (const mode of ['desktop', 'mobile']) {
  const { ctx, page } = await open(mode, '?mode=3d');
  for (const [i, step] of config.steps.entries()) {
    await toStep(page, step.id);
    const file = resolve(OUT, `stage-2-3d-${i + 1}-${step.id}-${mode}.png`);
    await page.screenshot({ path: file });
    console.log(`ok ${file.slice(ROOT.length + 1)}`);
  }
  // Карточка точки: светильник на шаге 1.
  await toStep(page, config.steps[0].id);
  // Клик по светильнику так, как его делает пользователь (клавиатура/мышь вызывают тот же click).
  const clicked = await page.evaluate(() => {
    const b = document.querySelector('button.hs[data-code="spot"]');
    if (!b) return false;
    b.click();
    return true;
  });
  await page.waitForTimeout(400);
  if (clicked && await page.locator('#card:not([hidden])').count()) {
    const file = resolve(OUT, `stage-2-3d-card-${mode}.png`);
    await page.screenshot({ path: file });
    console.log(`ok ${file.slice(ROOT.length + 1)}`);
  } else { problems++; console.log(`  карточка точки spot не открылась (${mode})`); }
  await ctx.close();
}

// 2D-вариант: шаг 4 (парящий потолок) — разрез узла вместо 3D.
for (const mode of ['desktop', 'mobile']) {
  const { ctx, page } = await open(mode, '?mode=2d');
  await toStep(page, 'floating');
  const file = resolve(OUT, `stage-2-3d-2d-${mode}.png`);
  await page.screenshot({ path: file });
  console.log(`ok ${file.slice(ROOT.length + 1)}`);
  await ctx.close();
}

await browser.close();
server.close();
if (problems) { console.log(`проблем: ${problems}`); process.exit(1); }
