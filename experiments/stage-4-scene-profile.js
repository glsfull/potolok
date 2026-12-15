async (page) => {
  const capture = {
    '#before': 'lighting-before', '#after': 'lighting-after',
    '#geometry-before': 'geometry-before', '#geometry-after': 'geometry-after',
    '#direct-render-after': 'direct-render-after',
  }[new URL(page.url()).hash];
  const grant = await page.request.post('http://127.0.0.1:25291/basic-auth');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const basic = await grant.json();
  const context = await page.context().browser().newContext({
    viewport: { width: 360, height: 800 }, deviceScaleFactor: 1.5, isMobile: true,
    httpCredentials: { ...basic, origin: 'https://naketano.ru' },
  });
  const tab = await context.newPage();
  const base = 'https://naketano.ru/staging/';
  const modulePath = new URL('potolok-v-razreze/scene/room3d.mjs', base).pathname;
  let step = 'load storefront';
  try {
    // This diagnostic instruments the synchronous renderer used without OffscreenCanvas.
    await context.addInitScript(() => Object.defineProperty(window, 'OffscreenCanvas', { value: undefined }));
    await context.route('**/*', async route => {
      const url = route.request().url();
      if (!url.startsWith(base)) return route.abort();
      if (new URL(url).pathname !== modulePath) return route.continue();
      const original = await route.fetch();
      const source = await original.text();
      const instrumented = source
        .replace('const { scene, film', "performance.mark('scene-before-room');\n  const { scene, film")
        .replace('const pmrem = new ', `performance.mark('scene-after-room');
  let triangles = 0;
  scene.traverse(node => {
    if (node.isMesh) triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3;
  });
  window.__stage4Triangles = triangles;
  const pmrem = new `)
        .replace('const camera = new THREE.PerspectiveCamera', "performance.mark('scene-after-lighting');\n  const camera = new THREE.PerspectiveCamera")
        .replace('    filmMesh.visible = !glossy;', "    filmMesh.visible = !glossy;\n    performance.mark('scene-before-draw');")
        .replace('    view = { pose,', "    performance.mark('scene-after-draw');\n    view = { pose,");
      await route.fulfill({ status: original.status(), contentType: 'text/javascript', body: instrumented });
    });
    await tab.goto(base, { waitUntil: 'domcontentloaded' });
    const necessary = tab.getByRole('button', { name: 'Только необходимые', exact: true });
    if (await necessary.isVisible()) await Promise.all([tab.waitForNavigation(), necessary.click()]);
    step = 'open mobile scene';
    await tab.locator('[data-np-scene] > summary').click();
    const iframe = tab.locator('[data-np-scene] iframe');
    await iframe.scrollIntoViewIfNeeded();
    const frame = iframe.contentFrame();
    await frame.locator('html[data-mode="3d"][data-ready="true"]').waitFor({ timeout: 60000 });
    step = 'collect first-frame measures';
    if (capture) await frame.locator('#viewport').screenshot({
      path: `docs/screenshots/issue-29-scene-${capture}.jpg`, type: 'jpeg', quality: 83,
    });
    return await frame.locator('html').evaluate(() => {
      const times = Object.fromEntries([...new Set(performance.getEntriesByType('mark').map(mark => mark.name))]
        .map(name => [name, performance.getEntriesByName(name)[0].startTime]));
      const delta = (start, end) => Math.round(times[end] - times[start]);
      const metrics = {
        buildRoom: delta('scene-before-room', 'scene-after-room'),
        environment: delta('scene-after-room', 'scene-after-lighting'),
        firstDraw: delta('scene-before-draw', 'scene-after-draw'),
        triangles: window.__stage4Triangles,
      };
      if (Object.values(metrics).some(value => !Number.isFinite(value))) throw new Error('Missing frame timings');
      const postProcessingModules = performance.getEntriesByType('resource')
        .filter(({ name }) => new URL(name).pathname.includes('/postprocessing/')).length;
      return { ...metrics, postProcessingModules };
    });
  } catch {
    throw new Error(`Scene profile failed at ${step}`);
  } finally {
    await context.close();
  }
}
