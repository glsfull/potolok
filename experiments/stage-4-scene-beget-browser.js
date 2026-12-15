// Playwright MCP, after starting stage-4-browser-auth.py with the protected staging credentials.
async (page) => {
  const credentials = await page.context().request.post('http://127.0.0.1:25291/basic-auth');
  if (!credentials.ok()) throw new Error('Provide the staging credentials with the local broker');
  const auth = await credentials.json();
  const site = 'https://naketano.ru/staging/';
  const paths = ['', 'vidy/', 'matovye/', 'satinovye/', 'glyancevye/', 'tkanevye/', 'paryashchie/',
    'tenevye/', 'dvuhurovnevye/', 'so-svetovymi-liniyami/', 'besshchelevye/', 'ceny/'];
  const steps = ['room', 'canvas', 'baguette', 'floating', 'niche'];
  const browser = page.context().browser();
  const results = [];

  async function checkFallback(reason, paths) {
    const context = await browser.newContext({
      viewport: { width: 360, height: 900 }, reducedMotion: reason === 'reduced-motion' ? 'reduce' : 'no-preference',
      httpCredentials: { ...auth, origin: 'https://naketano.ru' },
    });
    try {
      await context.route('**/*', route => {
        const url = route.request().url();
        if (!url.startsWith(site) || (reason === 'load-error' && new URL(url).pathname.endsWith('/room3d.mjs'))) {
          return route.abort();
        }
        return route.continue();
      });
      if (reason === 'no-3d' || reason === 'low-memory') {
        await context.addInitScript(reason => {
          if (reason === 'low-memory') {
            Object.defineProperty(navigator, 'deviceMemory', { get: () => 1 });
          } else {
            Object.defineProperty(window, 'OffscreenCanvas', { value: undefined });
            const getContext = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...args) {
              return type.startsWith('webgl') ? null : getContext.call(this, type, ...args);
            };
          }
        }, reason);
      }

      const tab = await context.newPage();
      tab.setDefaultTimeout(10000);
      for (const path of paths) {
        const opened = await tab.goto(site + path, { waitUntil: 'domcontentloaded' });
        if (!opened.ok()) throw new Error(`${path}: ${opened.status()}`);
        const scene = tab.locator('[data-np-scene]');
        await scene.waitFor();
        if (await scene.locator('iframe').count()) throw new Error(`${path}: scene loaded before opening`);
        await scene.evaluate(node => {
          node.scrollIntoView({ block: 'center', behavior: 'instant' });
          node.open = true;
        });
        const frame = scene.locator('iframe').contentFrame();
        const root = frame.locator('html[data-ready=true][data-mode="2d"]');
        await root.waitFor();
        for (const step of steps) {
          const section = frame.locator(`article.step[data-step="${step}"]`);
          await section.getByRole('heading', { level: 2 }).waitFor();
          await section.locator('img.flat__img[alt]').waitFor();
        }
        const fallback = await root.evaluate(() =>
          window.__ceiling3dEvents.find(event => event.goal === 'ceiling3d_fallback')?.params.reason);
        if (fallback !== reason) throw new Error(`${path}: expected ${reason}, received ${fallback}`);
        if (reason === 'reduced-motion' && path === '') {
          const points = ['spot', 'canvas', 'baguette', 'floatingProfile', 'niche'];
          const expected = await root.evaluate(async (_, points) => {
            const response = await fetch('../index.php?route=api/np/calculator&view=scene');
            if (!response.ok) throw new Error('Current prices unavailable');
            const { pricing, hotspots } = await response.json();
            const { priceLabel } = await import('./scene/scene.mjs');
            return points.map(code => priceLabel(pricing, hotspots.find(point => point.code === code)?.price_code));
          }, points);
          for (const [index, code] of points.entries()) {
            const hotspot = frame.locator(`#step-${steps[index]} .hs[data-code="${code}"]:not(.is-off)`).first();
            await hotspot.focus();
            const label = await hotspot.getAttribute('aria-label');
            await tab.keyboard.press('Enter');
            const card = frame.getByRole('dialog', { name: label, exact: true });
            await card.waitFor();
            const price = await card.locator('#cardPrice').textContent();
            const estimate = new URL(await card.getByRole('link', { name: 'Рассчитать потолок' }).getAttribute('href'));
            if (!expected[index] || price !== expected[index] || !estimate.href.startsWith(site) || estimate.hash !== '#calc') {
              throw new Error(`${code}: missing price or calculator link`);
            }
            await tab.keyboard.press('Escape');
            await card.waitFor({ state: 'hidden' });
            if (!await hotspot.evaluate(button => button === document.activeElement)) {
              throw new Error(`${code}: Escape did not restore focus`);
            }
          }
        }
      }
      results.push({ width: 360, reason, embeds: paths.length, stepsPerScene: steps.length });
    } finally {
      await context.close();
    }
  }

  await checkFallback('reduced-motion', paths);
  for (const reason of ['no-3d', 'low-memory', 'load-error']) await checkFallback(reason, ['']);
  return results;
}
