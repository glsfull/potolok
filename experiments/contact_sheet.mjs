// Нарезка длинного полностраничного снимка в «контактный лист»: колонки рядом, для просмотра глазами.
//   NODE_PATH=$(npm root -g) node experiments/contact_sheet.mjs IN.png OUT_PREFIX [colHeight=1800] [scale=0.5] [cols=4]
// Получится OUT_PREFIX-1.png, -2.png… (по cols колонок на лист).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require(require.resolve('playwright', { paths: (process.env.NODE_PATH || '').split(':').filter(Boolean) }));

const [inp, prefix, colH = '1800', sc = '0.5', colsArg = '4'] = process.argv.slice(2);
const buf = readFileSync(inp);
const w = buf.readUInt32BE(16);
const h = buf.readUInt32BE(20);
const H = Number(colH);
const scale = Number(sc);
const per = Number(colsArg);
const n = Math.ceil(h / H);
const url = 'data:image/png;base64,' + buf.toString('base64');
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (let s = 0; s * per < n; s++) {
  const cols = [];
  for (let i = s * per; i < Math.min(n, (s + 1) * per); i++) {
    cols.push(`<div style="width:${w * scale}px;height:${H * scale}px;background:url(${url}) 0 ${-i * H * scale}px/${w * scale}px auto no-repeat;outline:1px solid red;flex:none"></div>`);
  }
  await page.setViewportSize({ width: Math.ceil(cols.length * (w * scale + 8)), height: Math.ceil(H * scale) });
  await page.setContent(`<body style="margin:0;display:flex;gap:8px;background:#888">${cols.join('')}</body>`);
  await page.waitForTimeout(100);
  await page.screenshot({ path: `${prefix}-${s + 1}.png` });
  console.log(`${prefix}-${s + 1}.png`);
}
await browser.close();
