// Снимки для отчёта этапа 3 (docs/stage-3/README.md, PR #20): первый экран каждого макета на 1440 и 360,
// первый экран страниц дизайн-системы на 1440 и входная страница целиком. Имена: docs/screenshots/stage-3-<имя>-<ширина>.png.
// Полные листы всех страниц — experiments/stage3_design_shots.mjs (тяжёлые, в репозиторий не кладём).
//   python3 -m http.server 8765 --bind 127.0.0.1 &      # из корня репозитория
//   NODE_PATH=$(npm root -g) node experiments/stage3_report_shots.mjs [OUT_DIR]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const BASE = 'http://127.0.0.1:8765/site/design/';
const out = process.argv[2] || 'docs/screenshots';
mkdirSync(out, { recursive: true });
const MAKETI = ['glavnaya', 'vid-potolka', 'pomeshchenie', 'usluga', 'dlya-biznesa', 'metro', 'kalkulyator', 'portfolio', 'proekt', 'statya', 'kontakty', '404', 'spasibo'];
const DS = ['brendbuk', 'mudbord', 'koncept', 'ui-kit', 'sostoyaniya', 'motion', '3d-stil'];
const shots = [
  ...MAKETI.flatMap((p) => [1440, 360].map((w) => ({ url: `maketi/${p}.html`, name: `maket-${p}`, w }))),
  ...DS.map((p) => ({ url: `${p}.html`, name: `ds-${p}`, w: 1440 })),
  { url: 'index.html', name: 'hub', w: 1440, full: true },
];
const browser = await chromium.launch();
const errors = [];
for (const s of shots) {
  const mobile = s.w < 768;
  const ctx = await browser.newContext({ viewport: { width: s.w, height: mobile ? 780 : 900 }, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce', deviceScaleFactor: 1, locale: 'ru-RU' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${s.url}@${s.w}: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${s.url}@${s.w}: ${r.status()} ${r.url()}`); });
  await page.goto(BASE + s.url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const name = `${out}/stage-3-${s.name}-${s.w}.png`;
  await page.screenshot({ path: name, fullPage: !!s.full });
  console.log(name);
  await ctx.close();
}
await browser.close();
if (errors.length) { console.log('Ошибки:\n' + errors.join('\n')); process.exitCode = 1; }
