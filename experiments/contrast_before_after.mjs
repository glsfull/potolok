// До/после исправления контраста (F3 п. 6): кнопка «Рассчитать мой потолок» в тёмной секции 3D на главной.
// «До» — design.css из коммита до правки (подменяем запрос), «после» — текущий файл.
//   NODE_PATH=$(npm root -g) node experiments/contrast_before_after.mjs [коммит-до=680af92]
// Сервер: python3 -m http.server 8765 --bind 127.0.0.1 из корня. Пишет docs/screenshots/stage-3-kontrast-{do,posle}.png
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const BEFORE = process.argv[2] || '680af92';
const oldCss = execFileSync('git', ['show', `${BEFORE}:site/design/assets/design.css`]);
const browser = await chromium.launch();
for (const [name, old] of [['do', true], ['posle', false]]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  if (old) await page.route('**/assets/design.css', (r) => r.fulfill({ body: oldCss, contentType: 'text/css' }));
  await page.goto('http://127.0.0.1:8765/site/design/maketi/glavnaya.html', { waitUntil: 'load' });
  const btn = page.locator('a.btn-accent', { hasText: 'Рассчитать мой потолок' });
  await btn.scrollIntoViewIfNeeded();
  const info = await btn.evaluate((e) => getComputedStyle(e).color);
  const box = await btn.locator('xpath=..').boundingBox();
  await page.screenshot({ path: `docs/screenshots/stage-3-kontrast-${name}.png`, clip: { x: box.x - 24, y: box.y - 24, width: Math.min(box.width + 48, 1400), height: box.height + 48 } });
  console.log(name, 'цвет текста кнопки', info);
  await page.close();
}
await browser.close();
