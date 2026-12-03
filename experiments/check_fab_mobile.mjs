import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));
const b = await chromium.launch();
for (const w of [360, 1440]) {
  const p = await b.newPage({ viewport: { width: w, height: 780 } });
  await p.goto('http://127.0.0.1:8765/site/design/maketi/glavnaya.html');
  const fab = await p.locator('.fab-btn').isVisible();
  if (w === 360) { await p.click('.bottom-bar [data-fab-toggle]'); } else { await p.click('.fab-btn'); }
  const panel = await p.locator('#fab-panel').isVisible();
  const box = await p.locator('#fab-panel').boundingBox();
  console.log(w, 'fab-btn visible', fab, 'panel opens', panel, JSON.stringify(box));
  if (w === 360) await p.screenshot({ path: '/tmp/fold/fabpanel-360.png' });
}
await b.close();
