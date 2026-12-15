// Run against disposable ocStore or the closed Beget staging storefront.
import assert from 'node:assert/strict';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const staging = process.env.NP_STAGING_BASIC_FILE;
const base = new URL(staging ? 'https://naketano.ru/staging/' : (process.env.NP_PREVIEW_URL || 'http://127.0.0.1:8188/'));
assert(staging || base.hostname === '127.0.0.1', 'Use a local disposable installation or the closed Beget staging storefront');
let authorization = '';
if (staging) {
  assert.equal((await stat(staging)).mode & 0o077, 0, 'Set the credential file permissions to 600');
  const { username, password } = JSON.parse(await readFile(staging, 'utf8'));
  assert(typeof username === 'string' && username && typeof password === 'string' && password, 'Provide username and password');
  authorization = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
}
const prefix = process.env.NP_LIGHTHOUSE_PREFIX;
assert(prefix, 'Set NP_LIGHTHOUSE_PREFIX to the directory where you installed Lighthouse');
const packages = createRequire(resolve(prefix, 'package.json'));
const { navigation } = await import(pathToFileURL(packages.resolve('lighthouse')));
const { launch } = packages('puppeteer-core');
const reports = resolve(process.env.NP_LIGHTHOUSE_REPORTS || '/tmp/potolok-lighthouse-reports');
const articleId = Number(process.env.NP_PREVIEW_ARTICLE_ID || (staging ? 0 : 126));
assert(Number.isSafeInteger(articleId) && articleId >= 0);

const routes = {
  home: '',
  floating: 'paryashchie/',
  prices: 'ceny/',
  ...(articleId ? { article: `index.php?route=blog/article&article_id=${articleId}` } : {}),
  'home-with-scene': '',
};
const runs = process.argv.slice(2);
await mkdir(reports, { recursive: true });
const browser = await launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
  args: [
    '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking', '--no-proxy-server',
    `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${base.hostname}`,
    // Keep browser compositing on the default backend. Only WebGL may need software fallback.
    '--enable-unsafe-swiftshader',
  ],
});

try {
  for (const name of runs.length ? runs : Object.keys(routes)) {
    assert(Object.hasOwn(routes, name), `Unknown template ${name}`);
    const context = await browser.createBrowserContext();
    try {
      const page = await context.newPage();
      if (staging) {
        await page.setRequestInterception(true);
        page.on('request', request => {
          const url = request.url();
          if (url.startsWith(base.href)) return request.continue({ headers: { ...request.headers(), authorization } });
          if (/^(?:data|blob|chrome|about):/.test(url)) return request.continue();
          return request.abort();
        });
      }
      let target = new URL(routes[name], base);
      if (staging) {
        const options = { method: 'HEAD', redirect: 'manual', headers: { authorization } };
        let preflight = await fetch(target, options);
        if (preflight.status === 301) {
          target = new URL(preflight.headers.get('location'), target);
          assert(target.origin === base.origin && target.pathname.startsWith(base.pathname));
          preflight = await fetch(target, options);
        }
        assert.equal(preflight.status, 200);
      }
      const workerScripts = new Set();
      const request = async () => {
        const response = await page.goto(target.href, { waitUntil: 'domcontentloaded' });
        assert.equal(response.status(), 200);
        if (name === 'home-with-scene') {
          // Trigger the normal disclosure during the trace and wait for an actual 3D scene.
          await page.click('[data-np-scene] > summary');
          const iframe = await page.waitForSelector('[data-np-scene] iframe');
          await iframe.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
          const frame = await iframe.contentFrame();
          await frame.waitForSelector('html[data-ready="true"]', { timeout: 60000 });
          assert.equal(await frame.$eval('html', node => node.dataset.mode), '3d', 'Expected the WebGL scene');
          const renderer = await frame.$eval('#viewport canvas', node => node.dataset.renderer || 'main');
          console.log('WebGL renderer', renderer);
          if (renderer === 'worker') {
            const worker = page.workers().find(item => new URL(item.url()).pathname.endsWith('/room-worker.mjs'));
            assert(worker, 'Expected a running scene worker');
            workerScripts.add(worker.url());
            for (const url of await worker.evaluate(() => performance.getEntriesByType('resource').map(item => item.name))) {
              if (url.startsWith(new URL('potolok-v-razreze/', base).href) && /\.m?js$/.test(new URL(url).pathname)) workerScripts.add(url);
            }
          }
        }
      };
      const { lhr } = await navigation(page, name === 'home-with-scene' ? request : target.href, {
        flags: { onlyCategories: ['performance'], output: 'json', logLevel: 'error' },
      });
      assert.equal(lhr.runtimeError, undefined, name);
      const auditIds = ['largest-contentful-paint', 'total-blocking-time', 'cumulative-layout-shift'];
      const stagingResult = {
        score: lhr.categories.performance.score,
        audits: Object.fromEntries(auditIds.map(id => [id, lhr.audits[id].numericValue])),
      };
      await writeFile(resolve(reports, `${name}.json`), JSON.stringify(staging ? stagingResult : lhr));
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
        for (const url of workerScripts) scripts.add(url);
        let bytes = 0;
        for (const url of scripts) {
          assert(url.startsWith(new URL('potolok-v-razreze/', base).href));
          const response = await fetch(url, { redirect: 'error', headers: authorization ? { authorization } : {} });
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
