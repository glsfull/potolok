// Run in Playwright MCP with the staging credential broker and synthetic CRM records.
async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const base = 'https://naketano.ru/staging/';
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 900 }, httpCredentials: { ...basic, origin: 'https://naketano.ru' },
  });
  let step = 'admin login';
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    const tab = await context.newPage();
    await tab.goto(admin.url, { waitUntil: 'domcontentloaded' });
    await tab.locator('input[name="username"]').fill(admin.username);
    await tab.locator('input[name="password"]').fill(admin.password);
    await tab.locator('button[type="submit"]').click();
    const session = new URL(tab.url()).searchParams.get('user_token');
    if (!session) throw new Error('No ocStore session');
    const crm = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    crm.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: session });
    await tab.goto(crm.href, { waitUntil: 'domcontentloaded' });
    const entry = tab.getByRole('link', { name: 'Токены API', exact: true });
    if (fixture.before) {
      if (await entry.count()) throw new Error('API tokens already available');
      await tab.locator('#content .page-header').screenshot({
        path: 'docs/screenshots/issue-29-crm-api-before.jpg', type: 'jpeg', quality: 81,
      });
      return { tokenManagement: false };
    }

    step = 'issue a token without capturing the credential';
    await entry.click();
    const staff = tab.getByLabel('Сотрудник', { exact: true });
    await staff.waitFor();
    const form = tab.locator('form').filter({ has: staff });
    await form.screenshot({ path: 'docs/screenshots/issue-29-crm-api-after.jpg', type: 'jpeg', quality: 81 });
    async function issue() {
      await staff.selectOption(String(fixture.staff));
      const [response] = await Promise.all([
        tab.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('section=api_tokens')),
        form.getByRole('button', { name: 'Выдать токен' }).click(),
      ]);
      if (!response.headers()['cache-control']?.includes('no-store')) throw new Error('Cacheable token page');
      const token = await tab.locator('#np-crm-integration-token').inputValue();
      if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid issued token');
      return token;
    }
    const token = await issue();
    const call = (path, key, method = 'GET') => context.request.fetch(base + 'api/np/crm/' + path, {
      method, maxRedirects: 0, headers: key ? { 'X-Np-Crm-Token': key } : {},
    });

    step = 'verify API scope, audit and cache headers';
    const invalid = await call('deals');
    const own = await call('deal?deal_id=' + fixture.own, token);
    const foreign = await call('deal?deal_id=' + fixture.foreign, token);
    const listing = await call('deals', token);
    const visit = await call('visit?task_id=' + fixture.visit, token);
    const blockedPost = await call('deals', token, 'POST');
    if (invalid.status() !== 401 || own.status() !== 200 || foreign.status() !== 404 || listing.status() !== 200
      || visit.status() !== 200 || blockedPost.status() !== 405 || !own.headers()['cache-control']?.includes('no-store')) {
      throw new Error('Unexpected API responses ' + [invalid, own, foreign, listing, visit, blockedPost].map(r => r.status()).join('/'));
    }
    const { items } = await listing.json();
    if (items.length !== 1 || Number(items[0].deal_id) !== fixture.own || Object.hasOwn(items[0], 'phone')
      || Number((await own.json()).deal_id) !== fixture.own || Number((await visit.json()).task_id) !== fixture.visit) {
      throw new Error('Unexpected API contents');
    }

    step = 'verify rotation and revoke';
    const replacement = await issue();
    if (replacement === token || (await call('deals', token)).status() !== 401 || (await call('deals', replacement)).status() !== 200) {
      throw new Error('Previous token remained usable');
    }
    await tab.locator('.list-group-item').filter({ hasText: fixture.staffName }).getByRole('button', { name: 'Отозвать' }).click();
    await tab.getByRole('status').filter({ hasText: 'Токен отозван.' }).waitFor();
    if ((await call('deals', replacement)).status() !== 401) throw new Error('Revoked token remained usable');
    return { tokenManagement: true, personalViews: 2, scopedDeals: 1, rotation: true, revoked: true, mobileWidth: 390 };
  } catch (error) {
    const statuses = /^Unexpected API responses [0-9/]+$/.test(error.message) ? ' (' + error.message + ')' : '';
    throw new Error('CRM API check failed at ' + step + statuses);
  } finally {
    await context.close();
  }
}
