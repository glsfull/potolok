async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const context = await page.context().browser().newContext({
    viewport: { width: 1440, height: 900 }, httpCredentials: { ...basic, origin: 'https://naketano.ru' },
  });
  const tab = await context.newPage();
  const capture = (element, suffix) => element.screenshot({
    path: 'docs/screenshots/issue-29-crm-board-' + suffix + '.jpg', type: 'jpeg', quality: 83,
  });
  let step = 'admin login';
  try {
    await context.route('**/*', route => route.request().url().startsWith('https://naketano.ru/staging/')
      ? route.continue() : route.abort());
    await tab.goto(admin.url, { waitUntil: 'domcontentloaded' });
    await tab.locator('input[name="username"]').fill(admin.username);
    await tab.locator('input[name="password"]').fill(admin.password);
    await tab.locator('button[type="submit"]').click();
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    const crm = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    crm.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token });
    const pipeline = new URL(crm);
    pipeline.searchParams.set('pipeline_id', fixture.pipeline);
    const board = new URL(pipeline);
    board.searchParams.set('section', 'board');
    const deal = new URL(crm);
    deal.searchParams.set('section', 'deal');
    deal.searchParams.set('deal_id', fixture.deal);
    const content = tab.locator('#content > .container-fluid');
    const lanes = tab.locator('[data-crm-board]');
    const card = tab.locator('[data-board-deal="' + fixture.deal + '"]');
    const stage = id => lanes.locator('[data-stage="' + id + '"]');
    const transfer = tab.getByRole('form', {name: 'Перенос сделки'});
    const selectMove = async (from, to) => {
      await transfer.getByLabel('№ сделки').fill(String(fixture.deal));
      await transfer.getByLabel('Текущий этап').selectOption(String(from));
      await transfer.getByLabel('Новый этап').selectOption(String(to));
    };
    const submit = async () => {
      const [response] = await Promise.all([
        tab.waitForResponse(response => response.request().isNavigationRequest() && response.request().method() === 'POST'),
        transfer.getByRole('button', {name: 'Перенести'}).click(),
      ]);
      return response.status();
    };

    if (fixture.mode === 'before') {
      step = 'baseline deal list';
      await tab.goto(pipeline.href, { waitUntil: 'domcontentloaded' });
      await tab.getByRole('heading', {name: 'Сделки CRM'}).waitFor();
      await content.getByRole('link', {name: '№' + fixture.deal, exact: true}).waitFor();
      if (await lanes.count()) throw new Error('The board is already available');
      await capture(content, 'before');
      return { list: true, board: false };
    }

    step = 'open kanban';
    await tab.goto(board.href, { waitUntil: 'domcontentloaded' });
    await lanes.waitFor();
    if (fixture.mode === 'scale') {
      step = '1000 deals and deal card timing';
      const samples = [];
      for (let index = 0; index < 3; index++) {
        await tab.goto(board.href, { waitUntil: 'domcontentloaded' });
        if (await lanes.locator('[data-board-deal]').count() !== 1000) throw new Error('Missing open cards');
        const boardMs = await tab.evaluate(() => performance.getEntriesByType('navigation')[0].domContentLoadedEventStart);
        const firstDeal = new URL(await lanes.getByRole('link').first().getAttribute('href'), board);
        await tab.goto(firstDeal.href, { waitUntil: 'domcontentloaded' });
        await tab.getByRole('heading', {name: /^Сделка №/}).waitFor();
        const dealMs = await tab.evaluate(() => performance.getEntriesByType('navigation')[0].domContentLoadedEventStart);
        samples.push({ boardMs: Math.round(boardMs), dealMs: Math.round(dealMs) });
      }
      return { openDeals: 1000, samples };
    }

    await stage(fixture.new).locator(card).waitFor();
    await card.getByText('Срок этапа истёк').waitFor();
    step = 'drag card to Contacted';
    await card.dragTo(stage(fixture.contacted).locator('header'));
    await stage(fixture.contacted).locator(card).waitFor();
    await capture(content, 'after');

    step = 'refuse move with incomplete data';
    await selectMove(fixture.contacted, fixture.measure_scheduled);
    if (await submit() !== 422) throw new Error('Expected incomplete-data response');
    await tab.getByRole('alert').getByText(/удобные даты замера/).waitFor();
    await stage(fixture.contacted).locator(card).waitFor();

    step = 'complete deal fields';
    await tab.goto(deal.href, { waitUntil: 'domcontentloaded' });
    await tab.getByText('Данные для перехода по этапам', {exact: true}).click();
    await tab.getByLabel('Адрес объекта').fill('Синтетический адрес');
    await tab.getByLabel('Удобные даты замера').fill('В рабочие дни');
    await tab.getByRole('button', {name: 'Сохранить данные этапа'}).click();

    step = 'submit completed move with keyboard';
    await tab.goto(board.href, { waitUntil: 'domcontentloaded' });
    await selectMove(fixture.contacted, fixture.measure_scheduled);
    await transfer.getByRole('button', {name: 'Перенести'}).press('Enter');
    await stage(fixture.measure_scheduled).locator(card).waitFor();
    await tab.setViewportSize({width: 360, height: 900});
    const fits = await lanes.evaluate(lane => lane.scrollWidth > lane.clientWidth &&
      document.documentElement.scrollWidth <= innerWidth);
    if (!fits) throw new Error('Mobile board does not scroll within its container');
    await capture(content, 'mobile');
    await tab.setViewportSize({width: 1440, height: 900});

    step = 'require a loss reason and close deal';
    await selectMove(fixture.measure_scheduled, fixture.lost);
    if (await submit() !== 422) throw new Error('Expected a missing-loss-reason response');
    await tab.getByRole('alert').getByText(/причину провала/).waitFor();
    await selectMove(fixture.measure_scheduled, fixture.lost);
    await transfer.getByLabel('Причина провала').selectOption(String(fixture.reason));
    if (await submit() !== 302) throw new Error('Closing the deal did not redirect');
    await card.waitFor({state: 'detached'});
    step = 'find the closed deal in the filtered list';
    const closed = new URL(pipeline);
    closed.searchParams.set('state', 'closed');
    closed.searchParams.set('stage_id', fixture.lost);
    await tab.goto(closed.href, { waitUntil: 'domcontentloaded' });
    await content.getByRole('link', {name: '№' + fixture.deal, exact: true}).click();
    step = 'check stage history';
    const timeline = tab.getByRole('region', {name: 'Лента сделки'});
    await timeline.waitFor();
    if (await timeline.locator('[data-crm-event="stage"]').count() !== 3) throw new Error('Unexpected number of moves');
    await timeline.getByText(/Замер назначен → Провал/).waitFor();
    await capture(timeline, 'history');

    step = 'edit stage properties';
    const settings = new URL(pipeline);
    settings.searchParams.set('section', 'stages');
    await tab.goto(settings.href, { waitUntil: 'domcontentloaded' });
    await tab.getByRole('link', {name: 'Связались', exact: true}).click();
    await tab.getByLabel('Название').fill('Связались с клиентом');
    await tab.getByLabel('Порядок').fill('21');
    await tab.getByLabel('Цвет').fill('#6955aa');
    await tab.getByLabel('SLA, рабочих часов').fill('1.50');
    await tab.getByLabel('площадь', {exact: true}).check();
    await tab.getByRole('button', {name: 'Сохранить этап'}).click();
    await tab.getByRole('link', {name: 'Связались с клиентом', exact: true}).click();
    if (!(await tab.getByLabel('площадь', {exact: true}).isChecked()) ||
        await tab.getByLabel('SLA, рабочих часов').inputValue() !== '1.50') {
      throw new Error('Stage properties were not persisted');
    }
    return { drag: true, keyboard: true, requiredData: 422, lossReason: 422, moves: 3, mobile: true, setup: true };
  } catch {
    throw new Error('CRM board browser check failed at ' + step);
  } finally {
    await context.close();
  }
}
