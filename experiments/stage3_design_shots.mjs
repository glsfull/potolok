// Снимки дизайн-макетов этапа 3 (задача #19): 1440 и 360 px, весь лист.
//   python3 -m http.server 8765 --bind 127.0.0.1 &      # из корня репозитория
//   NODE_PATH=$(npm root -g) node experiments/stage3_design_shots.mjs [BASE] [OUT_DIR] [page1,page2…] [widths]
// BASE по умолчанию http://127.0.0.1:8765/site/design/, OUT_DIR — docs/screenshots, страницы — все макеты
// и страницы дизайн-системы, ширины — 1440,360. Режим «уменьшить движение»: появление блоков при прокрутке
// выключено, поэтому весь лист виден сразу (как увидит его человек, долистав страницу).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const [base = 'http://127.0.0.1:8765/site/design/', out = 'docs/screenshots', list, widths = '1440,360'] = process.argv.slice(2);
const PAGES = list ? list.split(',') : [
  'maketi/glavnaya', 'maketi/vid-potolka', 'maketi/pomeshchenie', 'maketi/usluga', 'maketi/dlya-biznesa', 'maketi/metro',
  'maketi/kalkulyator', 'maketi/portfolio', 'maketi/proekt', 'maketi/statya', 'maketi/kontakty'
];
const browser = await chromium.launch();
const errors = [];
for (const w of widths.split(',').map(Number)) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w > 800 ? 900 : 780 }, locale: 'ru-RU', reducedMotion: 'reduce', deviceScaleFactor: 1 });
  for (const p of PAGES) {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${p}@${w}: ${e.message}`));
    page.on('requestfailed', (r) => { if (!(r.resourceType() === 'media' && r.failure()?.errorText === 'net::ERR_ABORTED')) errors.push(`${p}@${w}: не загрузилось ${r.url()}`); }); // видео: Chromium сам обрывает первый запрос и докачивает диапазонами
    page.on('response', (r) => { if (r.status() >= 400) errors.push(`${p}@${w}: ${r.status()} ${r.url()}`); });
    await page.goto(`${base}${p}.html`, { waitUntil: 'networkidle', timeout: 60000 });
    await page.evaluate(() => document.fonts.ready);
    // видео (motion.html): дождаться, пока декодирован кадр превью, иначе на снимке чёрные рамки
    await page.evaluate(() => Promise.all([...document.querySelectorAll('video')].map((v) => v.readyState >= 2 ? 0 : new Promise((ok) => {
      v.addEventListener('loadeddata', ok, { once: true }); v.addEventListener('error', ok, { once: true }); v.preload = 'auto'; v.load(); setTimeout(ok, 8000);
    }))));
    await page.waitForTimeout(300);
    const name = `${out}/stage-3-${p.replace(/^maketi\//, '').replace(/\//g, '-')}-${w}.png`;
    await page.screenshot({ path: name, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 0) errors.push(`${p}@${w}: горизонтальная прокрутка ${overflow}px`);
    console.log(name);
    await page.close();
  }
  await ctx.close();
}
await browser.close();
if (errors.length) { console.log('Ошибки:\n' + errors.join('\n')); process.exitCode = 1; }
