// Снимок одного блока прототипа (по селектору) — для проверки глазами. Запуск:
// NODE_PATH=$(npm root -g) node experiments/crop_section.mjs site/prototypes/vid-potolka.html "#specs" /tmp/out.png [ширина]
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const [file, sel, out, width = '1440'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(width), height: 900 } });
await page.goto(`file://${resolve(file)}`);
await page.locator(sel).first().screenshot({ path: out });
await browser.close();
