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
  let releaseScene;
  const sceneScriptReady = new Promise(resolve => { releaseScene = resolve; });
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await context.route(url => url.pathname === '/staging/potolok-v-razreze/scene/app.mjs', async route => {
      await sceneScriptReady;
      await route.continue();
    });
    await context.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext;
      window.webglContexts = 0;
      window.drawCalls = 0;
      window.workerFrames = 0;
      window.Worker = class extends Worker {
        constructor(url, options) {
          super(url, options);
          if (new URL(url, location.href).pathname.endsWith('/room-worker.mjs')) {
            this.addEventListener('message', ({ data }) => {
              if (data.view) {
                window.workerFrames++;
                window.drawCalls++;
              }
            });
          }
        }
      };
      const Observer = window.IntersectionObserver;
      window.IntersectionObserver = class extends Observer {
        constructor(callback, options) {
          super((entries, observer) => {
            for (const entry of entries) {
              if (entry.target.id === 'ceiling3d') window.sceneInView = entry.isIntersecting;
            }
            callback(entries, observer);
          }, options);
        }
      };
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
    const necessary = tab.getByRole('button', { name: 'Только необходимые', exact: true });
    if (await necessary.isVisible()) await Promise.all([tab.waitForNavigation(), necessary.click()]);
    const scene = tab.locator('[data-np-scene]');
    const start = Date.now();
    await scene.evaluate(node => {
      node.scrollIntoView({ block: 'center', behavior: 'instant' });
      node.open = true;
    });
    const frame = scene.locator('iframe').contentFrame();
    const hero = frame.locator('.hero');
    await hero.waitFor({ state: 'attached' });
    if (await hero.isVisible()) throw new Error('Embedded hero is visible before the scene script loads');
    releaseScene();
    const root = frame.locator('html[data-mode="3d"][data-ready="true"]');
    await root.waitFor({ timeout: 60000 });
    const elapsed = Date.now() - start;
    const canvas = frame.locator('#viewport canvas');
    const specs = await canvas.evaluate(node => ({
      worker: node.dataset.renderer === 'worker' && window.workerFrames > 0,
      contexts: window.webglContexts, width: node.width, displayedWidth: node.clientWidth,
      postProcessingModules: performance.getEntriesByType('resource')
        .filter(({ name }) => new URL(name).pathname.includes('/postprocessing/')).length,
    }));
    if (!specs.worker || specs.contexts !== 0 || specs.width !== specs.displayedWidth || specs.postProcessingModules !== 0) {
      throw new Error(`Unexpected mobile scene resources ${JSON.stringify(specs)}`);
    }
    await tab.waitForFunction(() => document.querySelector('[data-np-scene] iframe').contentWindow.sceneInView === true);
    await canvas.screenshot({ scale: 'css', path: 'docs/screenshots/issue-29-scene-worker.jpg', type: 'jpeg', quality: 85});
    const stationary = await root.evaluate(async () => {
      const nextPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await nextPaint();
      const before = window.drawCalls;
      window.dispatchEvent(new Event('scroll'));
      await nextPaint();
      return before > 0 && before === window.drawCalls;
    });
    if (!stationary) throw new Error('A scroll event with the same position redrew the camera');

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

    await tab.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await tab.waitForFunction(() => document.querySelector('[data-np-scene] iframe').contentWindow.sceneInView === false);
    const offscreenDraws = await root.evaluate(() => window.drawCalls);
    await frame.locator('#ceiling3d').evaluate(node => scrollTo({
      top: node.offsetTop + node.offsetHeight - innerHeight, behavior: 'instant',
    }));
    await tab.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (await root.evaluate(() => window.drawCalls) !== offscreenDraws) throw new Error('Off-screen scene continued drawing');
    await scene.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await frame.locator('html[data-step="niche"]').waitFor();
    await tab.waitForFunction(draws => document.querySelector('[data-np-scene] iframe').contentWindow.drawCalls > draws, offscreenDraws);
    return { ...specs, elapsed, steps: 5, stationary, pausedWhenHidden: true, pausedOffscreen: true };
  } finally {
    releaseScene();
    await context.close();
  }
}
