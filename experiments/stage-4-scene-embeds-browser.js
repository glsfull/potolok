// Set the MCP tab to about:blank#0, #3, #6 or #9, use ?mobile before the hash for 360 px, then start the broker and run that batch.
async (page) => {
  const mobile = new URL(page.url()).searchParams.has('mobile');
  const offset = Number(new URL(page.url()).hash.slice(1));
  if (![0, 3, 6, 9].includes(offset)) throw new Error('Choose a scene batch by setting the tab hash');
  const credentials = await page.context().request.post('http://127.0.0.1:25291/basic-auth');
  if (!credentials.ok()) throw new Error('Provide the staging credentials with the local broker');
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const paths = ['', 'vidy/', 'matovye/', 'satinovye/', 'glyancevye/', 'tkanevye/', 'paryashchie/',
    'tenevye/', 'dvuhurovnevye/', 'so-svetovymi-liniyami/', 'besshchelevye/', 'ceny/'];
  const context = await page.context().browser().newContext({
    httpCredentials: { ...await credentials.json(), origin }, viewport: { width: mobile ? 360 : 1440, height: 900 },
  });
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const tab = await context.newPage();
    const results = [];
    for (const path of paths.slice(offset, offset + 3)) {
      const visit = await tab.goto(base + path, { waitUntil: 'domcontentloaded' });
      if (visit.status() !== 200 || tab.url() !== base + path) throw new Error(`${path}: unexpected URL or status`);
      const scene = tab.locator('[data-np-scene]');
      if (await scene.locator('iframe').count()) throw new Error(`${path}: scene loaded before opening`);
      await scene.evaluate(node => {
        node.scrollIntoView({ block: 'center', behavior: 'instant' });
        node.open = true;
      });
      const frame = scene.locator('iframe').contentFrame();
      await frame.locator('html[data-mode="3d"][data-ready="true"]').waitFor({ timeout: 60000 });
      // A desktop service page can still have a narrow frame beside its sidebar.
      const { frameWidth, bloom } = await frame.locator('html').evaluate(() => ({
        frameWidth: innerWidth,
        bloom: performance.getEntriesByType('resource')
          .some(({ name }) => new URL(name).pathname.endsWith('/postprocessing/UnrealBloomPass.js')),
      }));
      if (bloom !== (frameWidth > 760)) throw new Error(`${path}: incorrect postprocessing at ${frameWidth}px`);
      const sequence = await frame.locator('#ceiling3d').evaluate(async () => {
        const response = await fetch('./scene/scene-config.json');
        if (!response.ok) throw new Error('Scene configuration is unavailable');
        const config = await response.json();
        return config.steps.map(step => step.id);
      });
      if (sequence.join(',') !== 'room,canvas,baguette,floating,niche') throw new Error('Unexpected scene configuration');
      for (const [index, step] of sequence.entries()) {
        await frame.locator('#ceiling3d').evaluate((node, { index, count }) => {
          const span = node.offsetHeight - innerHeight;
          scrollTo({ top: node.offsetTop + span * (index + 0.5) / count, behavior: 'instant' });
        }, { index, count: sequence.length });
        await frame.locator(`html[data-step="${step}"] article.step[data-step="${step}"].is-active`).waitFor();
      }
      results.push({ width: tab.viewportSize().width, frameWidth, bloom, path, steps: sequence });
    }
    return results;
  } finally {
    await context.close();
  }
}
