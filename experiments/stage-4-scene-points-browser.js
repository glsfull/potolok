// Start the staging broker. Use about:blank#before to capture the baseline.
async (page) => {
  const baseline = new URL(page.url()).hash === '#before';
  const grant = await page.context().request.post('http://127.0.0.1:25291/basic-auth');
  if (!grant.ok()) throw new Error('Provide staging access through the local broker');
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const context = await page.context().browser().newContext({
    httpCredentials: { ...await grant.json(), origin },
    viewport: { width: 360, height: 800 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true,
  });
  let step = 'load stage';
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const configResponse = await context.request.get(base + 'potolok-v-razreze/scene/scene-config.json');
    const priceResponse = await context.request.get(base + 'index.php?route=api/np/calculator&view=scene');
    if (!configResponse.ok() || !priceResponse.ok()) throw new Error('Configuration or price list unavailable');
    const config = await configResponse.json();
    const data = await priceResponse.json();
    const updates = new Map(data.hotspots.map(point => [point.code, point]));
    const expectedPrice = (code) => {
      if (code === null) return 'цена — после бесплатного замера';
      const [group, key] = code.split('.');
      const item = data.pricing[group][key];
      let value;
      let unit = '₽/пог. м';
      if (group === 'canvas') value = Math.min(...item.tiers);
      else if (group === 'items') {
        value = item.price;
        if (key.endsWith('M2')) unit = '₽/м²';
        else if (!key.endsWith('M')) unit = '₽/шт.';
      } else if (group === 'install') value = item.pricePerM2;
      else value = item.pricePerM;
      if (group === 'canvas' || group === 'install') unit = '₽/м²';
      return `${group === 'canvas' ? 'от' : 'монтаж —'} ${value.toLocaleString('ru-RU').replace(/\s/g, ' ')} ${unit}`;
    };
    const tab = await context.newPage();
    const results = [];
    for (const mode of baseline ? ['3d'] : ['3d', '2d']) {
      step = `open ${mode}`;
      const opened = await tab.goto(base + `potolok-v-razreze/?mode=${mode}&embedded=1`, { waitUntil: 'domcontentloaded' });
      if (!opened.ok()) throw new Error('Scene failed to load');
      await tab.locator(`html[data-mode="${mode}"][data-ready="true"]`).waitFor({ timeout: 60000 });
      let checked = 0;
      const blocked = [];
      for (const [index, section] of config.steps.entries()) {
        step = `${mode} ${section.id}`;
        const article = tab.locator(`article.step[data-step="${section.id}"]`);
        if (mode === '3d') {
          await tab.locator('#ceiling3d').evaluate((node, { index, count }) => {
            const span = node.offsetHeight - innerHeight;
            scrollTo({ top: node.offsetTop + span * (index + 0.5) / count, behavior: 'instant' });
          }, { index, count: config.steps.length });
          await tab.locator(`html[data-step="${section.id}"][data-moving="false"]`).waitFor({ timeout: 40000 });
        } else await article.scrollIntoViewIfNeeded();
        const points = config.hotspots.filter(point => point.steps.includes(section.id));
        if (baseline) {
          const reachable = await tab.locator('#hotspots .hs:not(.is-off) .ring').evaluateAll(nodes => nodes.flatMap(node => {
            const { x, y, width, height } = node.getBoundingClientRect();
            const target = document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.hs');
            return target === node.closest('.hs') ? [target.dataset.code] : [];
          }));
          const missing = points.filter(point => !reachable.includes(point.code)).map(point => point.code);
          if (missing.length) {
            blocked.push({ step: section.id, codes: missing });
            if (blocked.length === 1) await tab.screenshot({
              path: 'docs/screenshots/issue-29-scene-points-before.jpg', type: 'jpeg', quality: 83,
            });
          }
          continue;
        }
        const picker = article.locator('.step__more summary');
        await picker.focus();
        await tab.keyboard.press('Enter');
        const buttons = article.locator('.step__chips button');
        if (await buttons.count() !== points.length) throw new Error('Point list differs from configuration');
        for (const point of points) {
          step = `${mode} ${point.code}`;
          const update = updates.get(point.code);
          const label = update?.title || point.title;
          const priceCode = update ? update.price_code : point.priceCode;
          const button = buttons.getByText(label, { exact: true });
          await button.focus();
          await tab.keyboard.press('Enter');
          const card = tab.getByRole('dialog', { name: label, exact: true });
          await card.waitFor();
          if (await card.locator('#cardPrice').innerText() !== expectedPrice(priceCode)) throw new Error('Price differs');
          const link = new URL(await card.locator('#cardMore').getAttribute('href'), tab.url());
          if (!link.href.startsWith(base) || link.href !== new URL(point.storefrontUrl, tab.url()).href) {
            throw new Error('Unexpected service link');
          }
          await tab.keyboard.press('Escape');
          await card.waitFor({ state: 'hidden' });
          if (!await button.evaluate(node => node === document.activeElement)) throw new Error('Focus was not returned');
          checked++;
        }
        if (mode === '3d' && index === 0) await tab.screenshot({
          path: 'docs/screenshots/issue-29-scene-points-after.jpg', type: 'jpeg', quality: 83,
        });
        await picker.focus();
        await tab.keyboard.press('Enter');
      }
      results.push({ mode, checked, blocked });
    }
    return results;
  } catch (error) {
    throw new Error(`Point verification stopped at ${step} (${error.name})`);
  } finally {
    await context.close();
  }
}
