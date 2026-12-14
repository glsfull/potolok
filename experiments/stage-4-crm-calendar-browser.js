async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const { roles, pipeline, deal, otherDeal, day, crewName } = fixture;
  const browser = page.context().browser();
  const contexts = [];
  const capture = (element, suffix) => element.screenshot({
    path: 'docs/screenshots/issue-29-crm-calendar-' + suffix + '.jpg', type: 'jpeg', quality: 83,
  });
  const login = async (account, width = 1440) => {
    const context = await browser.newContext({
      viewport: { width, height: 900 }, httpCredentials: { ...basic, origin: 'https://naketano.ru' },
    });
    contexts.push(context);
    await context.route('**/*', entry => entry.request().url().startsWith('https://naketano.ru/staging/')
      ? entry.continue() : entry.abort());
    const tab = await context.newPage();
    await tab.goto(admin.url, {waitUntil: 'domcontentloaded'});
    await tab.locator('input[name="username"]').fill(account.username);
    await tab.locator('input[name="password"]').fill(account.password);
    await tab.locator('button[type="submit"]').click();
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    const crm = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    crm.search = new URLSearchParams({ route: 'extension/module/np_crm', user_token: token });
    const url = (parameters) => crm.href + '&' + new URLSearchParams(parameters);
    const open = (parameters) => tab.goto(url(parameters), {waitUntil: 'domcontentloaded'});
    return { tab, url, open, context };
  };
  let step = 'leader login';
  try {
    const leader = await login(roles.leader);
    const dealPage = (dealId) => ({section: 'deal', deal_id: dealId});
    const calendar = {section: 'calendar', day};
    if (fixture.mode === 'before') {
      step = 'baseline booking form';
      await leader.open(dealPage(deal));
      const booking = leader.tab.locator('form').filter({has: leader.tab.getByRole('button', {name: 'Назначить выезд'})});
      if (await booking.getByLabel('Бригада для монтажа').count()) throw new Error('Crew selection already available');
      await capture(booking, 'before');
      return { crewSelector: false };
    }

    step = 'create an active crew';
    await leader.open({section: 'crews'});
    await leader.tab.getByLabel('Название').fill(crewName);
    await leader.tab.getByRole('button', {name: 'Сохранить бригаду'}).click();
    const link = leader.tab.getByRole('link', {name: crewName, exact: true});
    await link.waitFor();
    const crew = new URL(await link.getAttribute('href'), admin.url).searchParams.get('crew_id');
    if (!crew) throw new Error('Crew lacks a persisted ID');
    await leader.context.close();

    const book = async (account, type, time, assignee, crewId = '') => {
      await account.tab.getByLabel('Тип выезда').selectOption(type);
      await account.tab.getByLabel('Исполнитель').selectOption(String(assignee));
      await account.tab.getByLabel('Бригада для монтажа').selectOption(crewId);
      await account.tab.getByLabel('Дата и время (Москва)').fill(day + 'T' + time);
      await account.tab.getByRole('button', {name: 'Назначить выезд'}).click();
    };
    step = 'manager scope and appointments';
    const manager = await login(roles.manager);
    if ((await manager.open(dealPage(otherDeal))).status() !== 404) throw new Error('Manager saw an unassigned deal');
    if ((await manager.open({section: 'export', pipeline_id: pipeline})).status() !== 403) throw new Error('Manager can export');
    await manager.open(dealPage(deal));
    await book(manager, 'measure', '10:00', roles.field.id);
    await manager.tab.getByRole('status').getByText('Выезд добавлен в календарь.').waitFor();
    await book(manager, 'install', '10:30', roles.field.id, crew);
    await manager.tab.getByRole('alert').getByText(/Выезд не назначен/).waitFor();
    await book(manager, 'install', '11:00', roles.field.id, crew);
    await manager.tab.getByRole('status').getByText('Выезд добавлен в календарь.').waitFor();
    await capture(manager.tab.locator('form').filter({has: manager.tab.getByRole('button', {name: 'Назначить выезд'})}), 'booking');
    await manager.context.close();

    step = 'crew conflict and filtered calendar';
    const supervisor = await login(roles.leader);
    await supervisor.open(dealPage(otherDeal));
    await book(supervisor, 'install', '11:30', roles.other.id, crew);
    await supervisor.tab.getByRole('alert').getByText(/Выезд не назначен/).waitFor();
    await supervisor.open(calendar);
    await supervisor.tab.getByLabel('Бригада', {exact: true}).selectOption(crew);
    await supervisor.tab.getByRole('button', {name: 'Показать', exact: true}).click();
    await supervisor.tab.getByRole('link', {name: /11:00 · Монтаж/}).waitFor();
    if (await supervisor.tab.getByRole('link', {name: /10:00 · Замер/}).count()) throw new Error('Crew filter leaked a visit');
    await capture(supervisor.tab.locator('#content > .container-fluid'), 'crew');
    await supervisor.context.close();

    step = 'field route, estimate and completion at 360 px';
    const field = await login(roles.field, 360);
    await field.open(calendar);
    const morning = field.tab.getByRole('link', {name: /10:00 · Замер/});
    await morning.waitFor();
    await field.tab.getByRole('link', {name: /11:00 · Монтаж/}).waitFor();
    await capture(field.tab.locator('#content > .container-fluid'), 'route');
    const task = new URL(await morning.getAttribute('href'), admin.url).searchParams.get('task_id');
    await morning.click();
    await field.tab.getByText('Проверочная позиция сметы', {exact: false}).waitFor();
    if (await field.tab.getByRole('link', {name: /Открыть сделку/}).count()) throw new Error('Field staff saw a deal shortcut');
    if (!await field.tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth)) {
      throw new Error('Mobile visit overflows the viewport');
    }
    await capture(field.tab.locator('#content > .container-fluid'), 'visit');
    await field.tab.getByLabel(/Фото JPEG/).setInputFiles('examples/ceiling-3d/photos/float.webp');
    await field.tab.getByLabel('Размеры и заметки').fill('Синтетический контрольный замер');
    await field.tab.getByRole('button', {name: 'Отметить выполненным'}).click();
    await field.tab.getByRole('status').getByText('Выезд отмечен выполненным.').waitFor();
    const photo = {section: 'visit', task_id: task, photo: '1'};
    const permitted = await field.tab.request.get(field.url(photo));
    if (!permitted.ok() || !permitted.headers()['content-disposition']?.startsWith('attachment;')) {
      throw new Error('Assigned staff cannot retrieve photo');
    }
    if ((await field.open(dealPage(deal))).status() === 200 && await field.tab.getByText('Синтетический адрес проверки').count()) {
      throw new Error('Field staff retrieved deal address directly');
    }
    await field.context.close();

    step = 'foreign field staff and accounting permissions';
    const other = await login(roles.other, 360);
    await other.open(calendar);
    await other.tab.getByText('Выездов на этот день нет.').waitFor();
    if ((await other.tab.request.get(other.url(photo))).status() !== 404) throw new Error('Foreign photo was exposed');
    await other.context.close();
    const accountant = await login(roles.accountant);
    if ((await accountant.open(calendar)).status() !== 403) throw new Error('Accountant can access the calendar');
    await accountant.open(dealPage(deal));
    if (await accountant.tab.getByText('Проверочный контакт F4', {exact: true}).count() ||
        await accountant.tab.getByText('Синтетический адрес проверки', {exact: true}).count()) {
      throw new Error('Accountant can view contact data');
    }
    if ((await accountant.open({section: 'export', pipeline_id: pipeline})).status() !== 403) {
      throw new Error('Accountant can export');
    }
    return { managerScope: 404, staffConflict: true, crewConflict: true, mobileWidth: 360, photo: 200, foreignPhoto: 404, accountingExport: 403 };
  } catch {
    throw new Error('CRM calendar browser check failed at ' + step);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
}
