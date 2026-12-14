// Run with 13 isolated projects and the local Basic credential broker.
async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/basic-auth');
  if (!grant.ok()) throw new Error('Provide Basic credentials through the local broker');
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const catalog = `${base}portfolio/`;
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 812 }, httpCredentials: { ...await grant.json(), origin },
  });
  const tab = await context.newPage();
  tab.setDefaultTimeout(7500);
  let step = 'server-rendered pagination';
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const pageOne = await tab.request.get(catalog);
    const pageTwoUrl = `${catalog}page/2/`;
    const pageTwo = await tab.request.get(pageTwoUrl);
    const empty = await tab.request.get(`${catalog}page/3/`);
    const first = await tab.request.get(`${catalog}page/1/`, { maxRedirects: 0 });
    const cards = html => (html.match(/<article class="np-project-card">/g) || []).length;
    const secondHtml = await pageTwo.text();
    if (pageOne.status() !== 200 || cards(await pageOne.text()) !== 12 || pageTwo.status() !== 200
      || cards(secondHtml) !== 1 || !secondHtml.includes(`<link href="${pageTwoUrl}" rel="canonical"`)
      || empty.status() !== 404 || first.status() !== 301 || first.headers().location !== catalog) {
      throw new Error('SSR pages, first-page redirect or canonical differ');
    }

    step = 'append projects and restore history';
    await tab.goto(catalog);
    const essential = tab.getByRole('button', { name: 'Только необходимые', exact: true });
    if (await essential.isVisible()) await Promise.all([tab.waitForEvent('load'), essential.click()]);
    step = 'click show more';
    await tab.getByRole('link', { name: 'Показать ещё' }).click();
    step = 'receive second page address';
    await tab.waitForURL(pageTwoUrl);
    const count = expected => tab.waitForFunction(value => document.querySelectorAll('.np-project-card').length === value, expected);
    step = `append second page (${await tab.locator('.np-project-card').count()} projects)`;
    await count(13);
    step = 'restore the first page from history';
    await tab.goBack();
    await tab.waitForURL(catalog);
    await count(12);

    step = 'intersection of multiselect groups';
    await tab.locator('summary').filter({ hasText: 'Тип потолка' }).click();
    await tab.getByRole('checkbox', { name: 'Парящие потолки', exact: true }).check();
    await tab.getByRole('checkbox', { name: 'Матовые потолки', exact: true }).check();
    await tab.locator('summary').filter({ hasText: 'Помещение' }).click();
    await tab.getByRole('checkbox', { name: 'Потолки на кухню', exact: true }).check();
    await tab.getByRole('button', { name: 'Применить' }).click();
    await tab.waitForURL(url => url.searchParams.getAll('type[]').length === 2);
    await count(6);
    return { firstPage: 12, secondPage: 1, appended: 13, matched: 6, outside: 404 };
  } catch {
    throw new Error(`Portfolio pagination check failed at ${step}`);
  } finally {
    await context.close();
  }
}
