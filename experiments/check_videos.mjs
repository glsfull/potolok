// Проверка видео-превью motion.html: каждое видео загружается и декодируется в Chromium (есть длительность и кадр).
//   NODE_PATH=$(npm root -g) node experiments/check_videos.mjs [URL]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const url = process.argv[2] || 'http://127.0.0.1:8765/site/design/motion.html';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('requestfailed', (r) => console.log('requestfailed', r.url(), r.failure()?.errorText));
await page.goto(url, { waitUntil: 'networkidle' });
const res = await page.evaluate(() => Promise.all([...document.querySelectorAll('video')].map((v) => new Promise((ok) => {
  const done = () => ok({ src: v.getAttribute('src'), duration: +v.duration.toFixed(1), w: v.videoWidth, h: v.videoHeight, state: v.readyState });
  if (v.readyState >= 1) done(); else { v.addEventListener('loadedmetadata', done, { once: true }); v.addEventListener('error', () => ok({ src: v.src, error: v.error?.code }), { once: true }); v.load(); }
}))));
console.log(JSON.stringify(res, null, 1));
await browser.close();
