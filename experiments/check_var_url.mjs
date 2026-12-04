// Как браузеры разрешают относительный url() внутри CSS-переменной (--img), заданной в style="" страницы,
// если var(--img) используется в файле стилей из другой папки (assets/). Ответ определяет, какие пути писать.
//   NODE_PATH=$(npm root -g) node experiments/check_var_url.mjs [URL]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const url = process.argv[2] || 'http://127.0.0.1:8765/site/design/sostoyaniya.html';
for (const name of ['chromium', 'firefox', 'webkit']) {
  const b = await pw[name].launch();
  const p = await b.newPage();
  const bad = [];
  p.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  await p.goto(url, { waitUntil: 'networkidle' });
  const imgs = await p.evaluate(() => [...document.querySelectorAll('[style*="--img"]')].map((e) => getComputedStyle(e).backgroundImage).slice(0, 2));
  console.log(name, JSON.stringify(imgs), bad.length ? 'ОШИБКИ ' + bad.join('; ') : 'без 404');
  await b.close();
}
