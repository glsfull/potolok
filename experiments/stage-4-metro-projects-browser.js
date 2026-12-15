// Run with a published and a draft project in the synthetic station's district.
async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Provide the synthetic station IDs through the local broker');
  const { basic, fixture } = await grant.json();
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const metro = `${base}metro/`;
  const title = 'Синтетический проект у станции F4';
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 840 }, httpCredentials: { ...basic, origin },
  });
  const tab = await context.newPage();
  tab.setDefaultTimeout(7500);
  let step = 'server-rendered station links';
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const selected = await tab.request.get(`${metro}?station=${fixture.station}`);
    const html = await selected.text();
    if (!selected.ok() || !html.includes(title) || html.includes('Черновик проекта у станции F4')
      || html.includes('Синтетический проект другого района F4')) throw new Error('Wrong projects in SSR');
    const inactive = await tab.request.get(`${metro}?station=${fixture.inactive}`);
    const inactiveAjax = await tab.request.get(`${base}index.php?route=information/np_metro/projects&station=${fixture.inactive}`);
    if ((await inactive.text()).includes(title) || (await inactiveAjax.json()).html !== '') {
      throw new Error('Inactive station exposed project results');
    }

    step = 'show nearby projects on selection';
    await tab.goto(metro);
    const essential = tab.getByRole('button', { name: 'Только необходимые', exact: true });
    if (await essential.isVisible()) await Promise.all([tab.waitForEvent('load'), essential.click()]);
    const projects = tab.locator('[data-metro-projects]');
    await projects.waitFor({ state: 'hidden' });
    const input = tab.getByLabel('Станция метро, МЦК или МЦД');
    await input.fill('Синтетическая станция F4 · Люблинско-Дмитровская');
    const project = projects.getByRole('link', { name: title, exact: true });
    await project.waitFor();
    if (await projects.locator('.np-project-card').count() !== 1 || tab.url() !== metro) {
      throw new Error('Selecting a station returned an unexpected catalog');
    }
    await projects.screenshot({path:'docs/screenshots/issue-29-metro-projects-after.jpg', type:'jpeg', quality:81});
    const projectUrl = await project.getAttribute('href');
    if (!projectUrl?.startsWith(`${base}portfolio/`) || !(await tab.request.get(projectUrl)).ok()) {
      throw new Error('Related project link is broken');
    }

    step = 'clear previous projects on a new selection';
    await input.fill('Марьино · Люблинско-Дмитровская');
    await projects.waitFor({ state: 'hidden' });
    return { serverRendered: true, clientProjects: 1, hiddenForInactive: true, clearedAfterChange: true };
  } catch {
    throw new Error(`Metro projects browser check failed at ${step}`);
  } finally {
    await context.close();
  }
}
