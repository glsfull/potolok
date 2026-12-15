// Check lead routing on the closed staging site with synthetic staff and inquiries.
async (page) => {
  const credentials = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!credentials.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await credentials.json();
  const origin = 'https://naketano.ru';
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 900 }, httpCredentials: { ...basic, origin },
  });
  let step = 'admin login';
  try {
    await context.route('**/*', route => route.request().url().startsWith(origin + '/staging/')
      ? route.continue() : route.abort());
    const tab = await context.newPage();
    await tab.goto(admin.url, { waitUntil: 'domcontentloaded' });
    await tab.locator('input[name="username"]').fill(admin.username);
    await tab.locator('input[name="password"]').fill(admin.password);
    await tab.locator('button[type="submit"]').click();
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    const url = params => {
      const target = new URL('index.php', admin.url.replace(/\/?$/, '/'));
      target.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token, ...params });
      return target.href;
    };
    const screenshot = (locator, suffix) => locator.screenshot({
      path: 'docs/screenshots/issue-29-lead-routing-' + suffix + '.jpg', type: 'jpeg', quality: 81,
    });

    step = 'registry';
    await tab.goto(url({ section: 'leads' }), { waitUntil: 'domcontentloaded' });
    const routing = tab.getByRole('link', { name: 'Распределение заявок', exact: true });
    if (fixture.before) {
      if (await routing.count()) throw new Error('Routing settings already deployed');
      await screenshot(tab.locator('#content .page-header'), 'before');
      return { routing: false };
    }
    if (fixture.testInquiry) {
      step = 'test inquiry';
      await routing.click();
      const test = tab.locator('#lead-routing-test');
      const type = test.getByLabel('Тип тестовой заявки');
      await type.selectOption('service');
      const submit = async () => {
        const [response] = await Promise.all([
          tab.waitForResponse(item => item.request().method() === 'POST' && item.url().includes('lead_routing')),
          test.getByRole('button', { name: 'Проверить заявку', exact: true }).click(),
        ]);
        return response.status();
      };
      const station = test.getByLabel('Станция метро для замера');
      await station.selectOption({ index: 1 });
      if (await submit() !== 422) throw new Error('Station accepted for the service inquiry');
      await test.getByRole('alert').filter({ hasText: 'Станцию можно выбрать для заявки на замер' }).waitFor();
      await type.selectOption('service');
      await station.selectOption('0');
      if (await submit() !== 200) throw new Error('Service routing test failed');
      const result = test.locator('[data-lead-routing-result]');
      await result.getByText('Сервис и гарантия · Обращение', { exact: true }).waitFor();
      await result.getByText('Ответственный — не назначен.', { exact: true }).waitFor();
      await result.getByText('CRM 1', { exact: true }).waitFor();
      await screenshot(test, 'test-after');
      await type.selectOption('zamer');
      await station.selectOption({ index: 1 });
      if (await submit() !== 200) throw new Error('Station routing test failed');
      await result.getByText('B2C · Новая', { exact: true }).waitFor();
      return { testInquiry: true, service: 200, metro: 200, invalid: 422, mobileWidth: 390 };
    }

    step = 'set opening stage and rotation';
    await routing.click();
    await tab.getByLabel('Обратный звонок').selectOption(String(fixture.stage));
    await tab.getByLabel('Способ назначения').selectOption('round_robin');
    await tab.getByRole('checkbox', { name: 'Тест F4 Первый', exact: true }).check();
    await tab.getByRole('checkbox', { name: 'Тест F4 Второй', exact: true }).check();
    const save = tab.getByRole('button', { name: 'Сохранить распределение' });
    await save.click();
    await tab.getByRole('status').filter({ hasText: 'Распределение заявок сохранено.' }).waitFor();
    if ((await tab.getByLabel('Обратный звонок').inputValue()) !== String(fixture.stage)) throw new Error('Opening stage was not saved');
    await screenshot(tab.locator('[data-lead-routing] > fieldset').first(), 'after');
    const invalid = await context.request.post(url({ section: 'lead_routing' }), {
      form: { mode: 'manual', 'stages[callback]': String(fixture.closedStage) },
    });
    if (invalid.status() !== 422) throw new Error('Terminal opening stage was accepted');

    const submit = async (form, phone) => {
      const response = await context.request.post(origin + '/staging/index.php?route=api/np/lead', {
        headers: { Accept: 'application/json', Origin: origin },
        form: { form_id: form, phone, name: 'Тест распределения', consent: '1',
          utm_source: 'f4-routing-291214', metro_station_id: form === 'metro_zamer' ? String(fixture.station) : '' },
      });
      const body = await response.json();
      if (!response.ok() || !body.ok || !body.id) throw new Error('Lead submission failed: ' + response.status());
      await tab.goto(url({ section: 'lead', lead_id: String(body.id) }), { waitUntil: 'domcontentloaded' });
      const deal = tab.getByRole('link', { name: /^Сделка №/ });
      await deal.waitFor();
      const id = Number(new URL(await deal.getAttribute('href'), tab.url()).searchParams.get('deal_id'));
      await deal.click();
      return id;
    };

    step = 'first assigned deal';
    const first = await submit('callback', '+79990002962');
    await tab.getByText('Тестовый приём F4', { exact: true }).first().waitFor();
    if ((await tab.getByLabel('Менеджер', { exact: true }).inputValue()) !== String(fixture.first)) throw new Error('Wrong first manager');

    step = 'repeat keeps the same deal';
    if ((await submit('callback', '+79990002962')) !== first) throw new Error('Repeat opened a second deal');

    step = 'district assignment';
    await tab.goto(url({ section: 'lead_routing' }), { waitUntil: 'domcontentloaded' });
    await tab.getByLabel('Способ назначения').selectOption('district');
    await tab.getByLabel('Тестовый район F4', { exact: true }).selectOption(String(fixture.second));
    await save.click();
    await tab.getByRole('status').filter({ hasText: 'Распределение заявок сохранено.' }).waitFor();
    const districtDeal = await submit('metro_zamer', '+79990002963');
    if ((await tab.getByLabel('Менеджер', { exact: true }).inputValue()) !== String(fixture.second)) throw new Error('Wrong district assignment');
    await screenshot(tab.locator('#np-crm-manager').locator('xpath=ancestor::form'), 'assigned');
    return { routing: true, first, districtDeal, repeat: true, invalid: 422, mobileWidth: 390 };
  } catch (error) {
    const safeDetail = /Lead submission failed: \d{3}$/.test(error.message) ? ' (' + error.message + ')' : '';
    throw new Error('Lead routing check failed at ' + step + safeDetail);
  } finally {
    await context.close();
  }
}
