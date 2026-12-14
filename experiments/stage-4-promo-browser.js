// Run in Playwright MCP against the closed staging site with the credential broker.
async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const base = 'https://naketano.ru/staging/';
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 900 }, httpCredentials: { ...basic, origin: new URL(base).origin },
  });
  const tab = await context.newPage();
  const title = 'Тестовая акция для матовых потолков';
  const terms = 'Проверка скидки на закрытом стенде. Условия используются только в этом сценарии.';
  const catalog = new URL('akcii/', base);
  const campaign = new URL(`${fixture.slug}/`, catalog);
  const api = new URL('index.php?route=api/np/calculator', base);
  const landing = new URL('vidy/matovye/', base);
  const sitemap = new URL('sitemap-pages.xml', base);
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' });
  const today = date.format(new Date());
  const yesterday = date.format(new Date(Date.now() - 86400000));
  const tomorrow = date.format(new Date(Date.now() + 86400000));
  let step = 'admin login';
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    await tab.goto(admin.url, { waitUntil: 'domcontentloaded' });
    await tab.locator('input[name="username"]').fill(admin.username);
    await tab.locator('input[name="password"]').fill(admin.password);
    await tab.locator('button[type="submit"]').click();
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    const adminPage = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    adminPage.search = new URLSearchParams({ route: 'extension/module/np_promo', user_token: token, promo_id: '0' });
    tab.setDefaultTimeout(7500);

    step = 'create a single scoped draft';
    await tab.goto(adminPage.href, { waitUntil: 'domcontentloaded' });
    await tab.locator('#promo-title').fill(title);
    await tab.locator('#promo-slug').fill(fixture.slug);
    await tab.locator('#promo-date_start').fill(today);
    await tab.locator('#promo-date_end').fill(tomorrow);
    await tab.locator('#promo-discount').fill('12.5');
    await tab.locator('#promo-conditions').fill(terms);
    await tab.locator('input[name="landings[]"][value="11"]').check();
    await tab.locator('input[name="show_on_home"]').check();
    await tab.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await tab.getByRole('status').filter({ hasText: 'Акция сохранена.' }).waitFor();
    const saved = tab.url();
    if ((await tab.request.get(campaign.href)).status() !== 404) throw new Error('Draft visible');
    await tab.locator('input[name="status"]').check();
    await tab.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await tab.getByRole('status').filter({ hasText: 'Акция сохранена.' }).waitFor();

    step = 'render banner, landing badge and structured expiry';
    for (const [url, type] of [[base, 'home'], [landing.href, 'landing'], [campaign.href, 'detail']]) {
      await tab.goto(url, { waitUntil: 'domcontentloaded' });
      if (type === 'home') {
        const necessaryCookies = tab.getByRole('button', { name: 'Только необходимые', exact: true });
        await necessaryCookies.click();
        await tab.locator('[data-np-cookie-config][data-selected="1"]').waitFor({ state: 'attached' });
        await tab.locator('.np-promo-card').getByRole('link', { name: title }).waitFor();
        await tab.locator('.np-promo-card').screenshot({ path: 'docs/screenshots/issue-29-promo-home-after.jpg', type: 'jpeg', quality: 81 });
      } else {
        if (type === 'landing') {
          await tab.locator('.np-promo-badges').getByRole('link', { name: /Тестовая акция/ }).waitFor();
          await tab.locator('.np-page__head').scrollIntoViewIfNeeded();
          await tab.screenshot({path:'docs/screenshots/issue-29-promo-landing-after.jpg',type:'jpeg',quality:81,
            clip:{x:0,y:78,width:390,height:470}});
        } else {
          await tab.getByRole('heading', { name: title }).waitFor();
        }
        const nodes = (await tab.locator('script[type="application/ld+json"]').allTextContents())
          .flatMap(value => JSON.parse(value)['@graph'] ?? []);
        if (!nodes.some(node => node['@type'] === 'Offer' && node.name === title &&
            node.validThrough === `${tomorrow}T23:59:59+03:00`)) throw new Error('Missing structured expiry');
      }
    }
    const sitemapText = await (await tab.request.get(sitemap.href)).text();
    if (!sitemapText.includes(campaign.href)) throw new Error('Missing sitemap URL');
    const satin = await (await tab.request.get(new URL('vidy/satinovye/', base).href)).text();
    if (satin.includes(title)) throw new Error('Campaign leaked to unrelated landing');

    step = 'compare scoped browser and server estimates';
    await tab.goto(new URL('?area=100&canvas=matte#calc', base).href, { waitUntil: 'domcontentloaded' });
    const discount = tab.locator('[data-np-calc-promo]');
    await discount.getByRole('link', { name: title }).waitFor();
    const input = { area: 100, canvas: 'matte', items: { spotLight: 6, chandelier: 1, pipe: 0, lightLineM: 0, secondLevelM: 0 } };
    const quote = await (await tab.request.post(api.href, { data: { ...input, promoPercent: 50 } })).json();
    const shown = Number((await tab.locator('[data-np-calc-total]').textContent()).replace(/\D/g,''));
    if (quote.estimate.total !== shown || quote.estimate.discount !== Math.round(quote.estimate.subtotal / 8) ||
        quote.estimate.promotions.length !== 1) throw new Error('Quote mismatch or client override');
    await tab.locator('.np-calc__result').screenshot({ path: 'docs/screenshots/issue-29-promo-calculator-after.jpg', type: 'jpeg', quality: 81 });
    const other = await (await tab.request.post(api.href, {data:{...input,canvas:'satin'}})).json();
    if (other.estimate.discount !== 0 || other.estimate.promotions) throw new Error('Wrong quote received a discount');

    step = 'expire the fixture in admin and verify removal';
    await tab.goto(saved, { waitUntil: 'domcontentloaded' });
    await tab.locator('#promo-date_start').fill(yesterday);
    await tab.locator('#promo-date_end').fill(yesterday);
    await tab.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await tab.getByRole('status').filter({ hasText: 'Акция сохранена.' }).waitFor();
    if ((await tab.request.get(campaign.href)).status() !== 410) throw new Error('Expired campaign remains reachable');
    if ((await (await tab.request.get(sitemap.href)).text()).includes(campaign.href)) throw new Error('Expired campaign indexed');
    const after = await (await tab.request.post(api.href, {data:input})).json();
    if (after.estimate.discount !== 0) throw new Error('Expired campaign still applies');
    await tab.locator('input[name="repeatable"]').check();
    await tab.getByRole('button', { name: 'Сохранить', exact: true }).click();
    await tab.getByRole('status').filter({ hasText: 'Акция сохранена.' }).waitFor();
    const repeat = await tab.request.get(campaign.href, { maxRedirects: 0 });
    if (repeat.status() !== 301 || new URL(repeat.headers().location, base).href !== catalog.href) {
      throw new Error('Repeatable campaign failed to redirect');
    }
    return { matches: true, discount: quote.estimate.discount, expired: 410, repeatable: 301, viewport: 390 };
  } catch {
    throw new Error(`Promotion check failed at ${step}`);
  } finally {
    await context.close();
  }
}
