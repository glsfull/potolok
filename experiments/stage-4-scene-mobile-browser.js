// Run in Playwright MCP after starting stage-4-browser-auth.py.
async (page) => {
  const credentials = await page.context().request.post('http://127.0.0.1:25291/basic-auth');
  if (!credentials.ok()) throw new Error('Provide the staging credentials with the local broker');
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const context = await page.context().browser().newContext({
    httpCredentials: { ...await credentials.json(), origin },
    viewport: { width: 360, height: 800 }, deviceScaleFactor: 3,
    isMobile: true, hasTouch: true, reducedMotion: 'no-preference',
  });
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await context.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      window.webglContexts = 0;
      window.drawCalls = 0;
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        const context = getContext.call(this, type, ...args);
        if (type === 'webgl2' && context) window.webglContexts++;
        return context;
      };
      for (const name of ['drawArrays', 'drawElements']) {
        const draw = WebGL2RenderingContext.prototype[name];
        WebGL2RenderingContext.prototype[name] = function(...args) {
          window.drawCalls++;
          return draw.apply(this, args);
        };
      }
    });
    const tab = await context.newPage();
    const opened = await tab.goto(base, { waitUntil: 'domcontentloaded' });
    if (!opened.ok()) throw new Error(`Storefront returned ${opened.status()}`);
    const scene = tab.locator('[data-np-scene]');
    const start = Date.now();
    await scene.evaluate(node => {
      node.scrollIntoView({ block: 'center', behavior: 'instant' });
      node.open = true;
    });
    const frame = scene.locator('iframe').contentFrame();
    const root = frame.locator('html[data-mode="3d"][data-ready="true"]');
    await root.waitFor({ timeout: 60000 });
    const elapsed = Date.now() - start;
    const canvas = frame.locator('#viewport canvas');
    const specs = await canvas.evaluate(node => ({
      contexts: window.webglContexts, width: node.width, displayedWidth: node.clientWidth,
    }));
    if (specs.contexts !== 1 || specs.width !== specs.displayedWidth) {
      throw new Error(`Unexpected mobile scene resources ${JSON.stringify(specs)}`);
    }

    await frame.locator('#viewport').screenshot({
      path: 'docs/screenshots/issue-29-mobile-3d-after.jpg', type: 'jpeg', quality: 83, scale: 'css',
    });
    for (const [index, step] of ['room', 'canvas', 'baguette', 'floating', 'niche'].entries()) {
      await frame.locator('#ceiling3d').evaluate((node, index) => {
        const span = node.offsetHeight - innerHeight;
        scrollTo({ top: node.offsetTop + span * (index + 0.5) / 5, behavior: 'instant' });
      }, index);
      await frame.locator(`html[data-step="${step}"][data-moving="false"]`).waitFor({ timeout: 30000 });
      const hotspot = frame.locator('#hotspots .hs:not(.is-off)').first();
      await hotspot.locator('.ring').waitFor();
      await hotspot.focus();
      await tab.keyboard.press('Enter');
      const card = frame.getByRole('dialog', { name: await hotspot.getAttribute('aria-label'), exact: true });
      await card.waitFor();
      await tab.keyboard.press('Escape');
      await card.waitFor({ state: 'hidden' });
    }
    const before = await root.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      return window.drawCalls;
    });
    await frame.locator('#ceiling3d').evaluate(node => scrollTo({ top: node.offsetTop, behavior: 'instant' }));
    await frame.locator('html[data-step="room"][data-moving="false"]').waitFor();
    const paused = await root.evaluate(() => window.drawCalls);
    if (!before || paused !== before) throw new Error('Hidden scene continued drawing');
    await root.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await frame.locator('html[data-step="room"][data-moving="true"]').waitFor();
    return { ...specs, elapsed, steps: 5, pausedWhenHidden: true };
  } finally {
    await context.close();
  }
}
