// Run against disposable ocStore with an approved theme and a published fixture article.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const base = new URL(process.env.NP_PREVIEW_URL || 'http://127.0.0.1:8188/');
assert.equal(base.hostname, '127.0.0.1', 'Use a local disposable installation');
const prefix = process.env.NP_LIGHTHOUSE_PREFIX;
assert(prefix, 'Set NP_LIGHTHOUSE_PREFIX to the directory where you installed Lighthouse');
const packages = createRequire(resolve(prefix, 'package.json'));
const { navigation } = await import(pathToFileURL(packages.resolve('lighthouse')));
const { launch } = packages('puppeteer-core');
const reports = resolve(process.env.NP_LIGHTHOUSE_REPORTS || '/tmp/potolok-lighthouse-reports');
const articleId = Number(process.env.NP_PREVIEW_ARTICLE_ID || 126);
assert(Number.isSafeInteger(articleId) && articleId > 0);

const routes = {
  home: '',
  floating: 'paryashchie/',
  prices: 'ceny/',
  article: `index.php?route=blog/article&article_id=${articleId}`,
  'home-with-scene': '',
};
const runs = process.argv.slice(2);
await mkdir(reports, { recursive: true });
const browser = await launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
  args: [
    '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  ],
});

try {
  for (const name of runs.length ? runs : Object.keys(routes)) {
    assert(Object.hasOwn(routes, name), `Unknown template ${name}`);
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      const target = new URL(routes[name], base).href;
      let request = target;
      if (name === 'home-with-scene') {
        request = async () => {
          const response = await page.goto(target, { waitUntil: 'domcontentloaded' });
          assert.equal(response.status(), 200);
          // Trigger the normal disclosure during the trace and wait for an actual 3D scene.
          await page.click('[data-np-scene] > summary');
          const iframe = await page.waitForSelector('[data-np-scene] iframe');
          await iframe.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
          const frame = await iframe.contentFrame();
          await frame.waitForSelector('html[data-mode="3d"][data-ready="true"]');
        };
      }
      const { lhr } = await navigation(page, request, {
        flags: { onlyCategories: ['performance'], output: 'json', logLevel: 'error' },
      });
      await writeFile(resolve(reports, `${name}.json`), JSON.stringify(lhr));
      assert.equal(lhr.runtimeError, undefined, name);
      console.log([
        name, Math.round(lhr.categories.performance.score * 100),
        lhr.audits['largest-contentful-paint'].displayValue,
        lhr.audits['total-blocking-time'].displayValue,
        lhr.audits['cumulative-layout-shift'].displayValue,
      ].join('\t'));
      if (name === 'home-with-scene') {
        const scripts = new Set(lhr.audits['network-requests'].details.items
          .filter(item => item.resourceType === 'Script' && item.url.startsWith(new URL('potolok-v-razreze/', base).href))
          .map(item => item.url));
        let bytes = 0;
        for (const url of scripts) {
          const response = await fetch(url, { redirect: 'error' });
          assert(response.ok, url);
          bytes += gzipSync(Buffer.from(await response.arrayBuffer()), { level: 9 }).length;
        }
        console.log(`Scene scripts\t${scripts.size}\t${bytes} gzip bytes`);
      }
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
