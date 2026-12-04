// Видео-превью ключевых анимаций (ТЗ 2.6.12 шаг 5, F3 п. 3; задача #19): записывает сценарии с макетов
// этапа 3 в site/design/video/*.webm через Playwright recordVideo (Chromium, без звука).
//   python3 -m http.server 8765 --bind 127.0.0.1   # из корня репозитория
//   NODE_PATH=$(npm root -g) node experiments/record_motion.mjs [BASE] [только,эти,id]
//   NODE_PATH=$(npm root -g) node experiments/record_motion.mjs --posters   # только обложки из готовых .webm
// Обложка (poster) — кадр сценария в момент posterAt, WebP: видео без неё показывает пустой первый кадр,
// а без поддержки Range на сервере браузер не может перемотать к нужному кадру.
// Кадры-проверки (последний кадр и по кадру в секунду) пишутся в /tmp/motion-frames/ — для глаза, в репозиторий не идут.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const ROOT = resolve(new URL('..', import.meta.url).pathname);
const POSTERS_ONLY = process.argv.includes('--posters');
const ARGS = process.argv.slice(2).filter((a) => a !== '--posters');
const BASE = ARGS[0] || 'http://127.0.0.1:8765/site/design/maketi/';
const ONLY = ARGS[1] ? ARGS[1].split(',') : null;
const OUT = join(ROOT, 'site/design/video');
const FRAMES = '/tmp/motion-frames';
mkdirSync(OUT, { recursive: true });
mkdirSync(FRAMES, { recursive: true });

// Сжатие: ffmpeg из поставки Playwright (VP9, CRF 42, без звука) — запись 1–2,5 МБ → 0,1–0,4 МБ.
// Можно указать свой: FFMPEG=/usr/bin/ffmpeg.
function findFfmpeg() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  const dir = join(homedir(), '.cache/ms-playwright');
  for (const d of existsSync(dir) ? readdirSync(dir).filter((x) => x.startsWith('ffmpeg')).sort().reverse() : []) {
    const f = join(dir, d, 'ffmpeg-linux');
    if (existsSync(f)) return f;
  }
  throw new Error('нет ffmpeg: задайте FFMPEG=…');
}
const FF = findFfmpeg();

const pause = (page, ms) => page.waitForTimeout(ms);
// Плавная прокрутка колесом: шагами по 60 px, как у мыши с «мягкой» прокруткой.
async function wheel(page, dy, ms = 1500) {
  const steps = Math.max(1, Math.round(Math.abs(dy) / 60));
  for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, Math.sign(dy) * 60); await pause(page, ms / steps); }
}
async function scrollTo(page, sel, offset = 80) {
  await page.evaluate(([s, o]) => { const el = document.querySelector(s); window.scrollTo(0, el.getBoundingClientRect().top + scrollY - o); }, [sel, offset]);
}
async function glide(page, from, to, ms = 900) {
  const n = 24;
  for (let i = 0; i <= n; i++) { await page.mouse.move(from[0] + (to[0] - from[0]) * i / n, from[1] + (to[1] - from[1]) * i / n); await pause(page, ms / n); }
}
async function center(page, sel) {
  const b = await page.locator(sel).first().boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
}

const DESKTOP = { width: 1280, height: 800 };
const SCENARIOS = [
  {
    id: 'm1-m2-m9-pervyj-ekran', posterAt: 1.5, title: 'M1 · M2 · M9 — первый экран и прокрутка',
    note: 'световая линия у потолка и в шапке, параллакс фото ≤ 10 %, появление блоков по ступенькам', page: 'glavnaya.html', viewport: DESKTOP,
    async run(page) {
      await pause(page, 1600);
      await wheel(page, 900, 2600);
      await pause(page, 500);
      await wheel(page, 900, 2200);
      await pause(page, 900);
    },
  },
  {
    id: 'm3-m4-m12-navedenie', posterAt: 3, title: 'M3 · M4 · M12 — наведение',
    note: 'подъём карточки с янтарной рамкой, свечение кнопки, подчёркивание меню', page: 'glavnaya.html', viewport: DESKTOP,
    async run(page) {
      await scrollTo(page, '#types', 40).catch(() => scrollTo(page, '.grid-4', 160));
      await pause(page, 900);
      const cards = page.locator('.grid-4 .card');
      for (let i = 0; i < 4; i++) { const [x, y] = await center(page, `.grid-4 .card >> nth=${i}`); await glide(page, [x - 120, y], [x, y], 300); await pause(page, 450); }
      await page.evaluate(() => window.scrollTo(0, 0));
      await pause(page, 500);
      const navs = page.locator('.main-nav a');
      const n = Math.min(4, await navs.count());
      for (let i = 0; i < n; i++) { await navs.nth(i).hover(); await pause(page, 380); }
      await page.locator('.hero .btn-accent').first().hover();
      await pause(page, 900);
      await page.mouse.down(); await pause(page, 200); await page.mouse.up();
      await pause(page, 600);
      void cards;
    },
  },
  {
    id: 'm5-kalkulyator', posterAt: 3.5, title: 'M5 — счётчик цены в калькуляторе',
    note: 'площадь, полотно, высота > 3 м: число «докручивается» за 400 мс, цена вспыхивает', page: 'kalkulyator.html', viewport: DESKTOP,
    async run(page) {
      await scrollTo(page, '[data-calc]', 90);
      await pause(page, 800);
      const area = page.locator('[data-calc-field="area"]').first();
      await area.click();
      for (const v of ['14', '18', '24']) { await area.fill(v); await area.dispatchEvent('input'); await pause(page, 900); }
      const canvas = page.locator('[data-calc-field="canvas"]');
      for (const i of [2, 4]) { await canvas.nth(i).check({ force: true }).catch(() => canvas.nth(i).click({ force: true })); await pause(page, 900); }
      const h = page.locator('[data-calc-field="height"]').first();
      if (await h.count()) { await h.check({ force: true }).catch(() => h.click({ force: true })); await pause(page, 1100); }
    },
  },
  {
    id: 'm6-m11-faktura-3d', posterAt: 3.5, title: 'M6 · M11 — фактура с бликом и шаги 3D-сцены',
    note: 'мат → сатин → глянец, блик идёт за курсором; шаги сцены и подсказка точки', page: 'vid-potolka.html', viewport: DESKTOP,
    async run(page) {
      await scrollTo(page, '.texture-demo', 120);
      await pause(page, 700);
      const box = await page.locator('.texture-demo').boundingBox();
      for (const t of ['Сатин', 'Глянец']) {
        await page.locator('.texture-switch .chip', { hasText: t }).first().click();
        await glide(page, [box.x + box.width * .15, box.y + box.height * .3], [box.x + box.width * .85, box.y + box.height * .6], 1100);
        await pause(page, 300);
      }
      await scrollTo(page, '#ceiling3d', 40);
      await pause(page, 700);
      const steps = page.locator('.scene3d-steps li');
      for (let i = 0; i < Math.min(3, await steps.count()); i++) { await steps.nth(i).click(); await pause(page, 600); }
      await page.locator('.hotspot').nth(1).click();
      await pause(page, 1300);
    },
  },
  {
    id: 'm8-m13-dialog-faq', posterAt: 6.5, title: 'M8 · M13 — диалог и FAQ',
    note: 'ответ FAQ проявляется, «+» поворачивается в «×»; диалог «Вызвать замерщика» въезжает за 320 мс', page: 'usluga.html', viewport: DESKTOP,
    async run(page) {
      await scrollTo(page, '.faq', 120);
      await pause(page, 700);
      const sum = page.locator('.faq summary');
      for (let i = 0; i < Math.min(3, await sum.count()); i++) { await sum.nth(i).click(); await pause(page, 750); }
      // «Заказать звонок» с 74bc892 живёт в панели «Написать»; диалог открываем видимой кнопкой шапки
      await page.locator('[data-open="dlg-zamer"]:visible').first().click();
      await pause(page, 1400);
      await page.keyboard.press('Escape');
      await pause(page, 600);
    },
  },
  {
    id: 'mobile-360', posterAt: 1.5, title: 'Мобайл 360 — главная',
    note: 'те же правила на телефоне: линия, появление блоков, нижняя панель и кнопка «Написать»', page: 'glavnaya.html', viewport: { width: 360, height: 740 }, mobile: true,
    async run(page) {
      await pause(page, 1500);
      await wheel(page, 1500, 3200);
      await pause(page, 600);
      const fab = page.locator('.fab-btn').first();
      if (await fab.count() && await fab.isVisible()) { await fab.click(); await pause(page, 1200); await fab.click(); }
      await pause(page, 600);
    },
  },
];

const browser = await chromium.launch();

// Кадр из .webm (ffmpeg умеет писать только PNG) → WebP через canvas в Chromium
async function makePoster(sc) {
  const png = join(FRAMES, `${sc.id}-poster.png`);
  execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(sc.posterAt), '-i', join(OUT, `${sc.id}.webm`), '-frames:v', '1', png]);
  const page = await browser.newPage();
  const b64 = await page.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/webp', 0.72).split(',')[1];
  }, `data:image/png;base64,${readFileSync(png).toString('base64')}`);
  await page.close();
  writeFileSync(join(OUT, `${sc.id}.webp`), Buffer.from(b64, 'base64'));
}

if (POSTERS_ONLY) {
  for (const sc of SCENARIOS) if (!ONLY || ONLY.includes(sc.id)) { await makePoster(sc); console.log(sc.id, 'обложка'); }
  await browser.close();
  process.exit(0);
}

const manifest = [];
for (const sc of SCENARIOS) {
  if (ONLY && !ONLY.includes(sc.id)) continue;
  const size = sc.mobile ? sc.viewport : { width: 960, height: 600 };
  const ctx = await browser.newContext({
    viewport: sc.viewport, deviceScaleFactor: 1, isMobile: !!sc.mobile, hasTouch: !!sc.mobile,
    reducedMotion: 'no-preference', recordVideo: { dir: '/tmp/motion-raw', size },
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(BASE + sc.page, { waitUntil: 'networkidle' });
  const half = sc.run(page);
  await half;
  await page.screenshot({ path: join(FRAMES, `${sc.id}.png`) });
  const video = page.video();
  await ctx.close();
  const dst = join(OUT, `${sc.id}.webm`);
  execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-i', await video.path(),
    '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '42', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-an', dst]);
  execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', '-i', dst, '-r', '1', join(FRAMES, `${sc.id}-%02d.png`)]);
  await makePoster(sc);
  const kb = Math.round(statSync(dst).size / 1024);
  manifest.push({ id: sc.id, title: sc.title, note: sc.note, page: sc.page, width: size.width, height: size.height, kb });
  console.log(sc.id, `${kb} KB`, errors.length ? `ОШИБКИ: ${errors.join('; ')}` : 'ok');
}
await browser.close();
if (!ONLY) writeFileSync(join(OUT, 'video.json'), JSON.stringify(manifest, null, 2) + '\n');
