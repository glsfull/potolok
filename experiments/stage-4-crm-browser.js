// Run with Playwright MCP on disposable ocStore at 127.0.0.1:8188.
// Seed synthetic deal 1, the preview administrator, and CRM fixture users
// demo_manager (group 21), demo_field and demo_other (group 22).
async (page) => {
  const browser = page.context().browser();
  const base = 'http://127.0.0.1:8188/admin/';
  const route = 'extension/module/np_crm';
  const day = new Date(Date.now() + 3 * 86400 * 1000).toISOString().slice(0, 10);
  const contexts = [];
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const login = async (username, password, viewport) => {
    const context = await browser.newContext({ viewport });
    contexts.push(context);
    await context.route('**/*', request => new URL(request.request().url()).origin === new URL(base).origin
      ? request.continue() : request.abort());
    const tab = await context.newPage();
    await tab.goto(base);
    await tab.locator('#input-username').fill(username);
    await tab.locator('#input-password').fill(password);
    await tab.locator('button[type=submit]').click();
    await tab.waitForURL(/user_token=/);
    const token = new URL(tab.url()).searchParams.get('user_token');
    const url = (section) => base + 'index.php?route=' + route + '&user_token=' + token + '&' + section;
    return { tab, token, url };
  };
  try {
    const owner = await login('preview', 'disposable-local-preview', { width: 1280, height: 900 });
    await owner.tab.goto(base + 'index.php?route=extension/extension/module/install&extension=np_crm&user_token=' + owner.token);
    await owner.tab.goto(owner.url('section=settings'));
    await owner.tab.getByLabel('Менеджер', { exact: true }).selectOption('21');
    await owner.tab.getByLabel('Замерщик / бригадир').selectOption('22');
    await owner.tab.getByRole('button', { name: 'Сохранить настройки' }).click();
    await owner.tab.getByText('Группы сохранены.').waitFor();
    await owner.tab.goto(owner.url('section=deal&deal_id=1'));
    await owner.tab.getByLabel('Менеджер', { exact: true }).selectOption('21');
    await owner.tab.getByRole('button', { name: 'Назначить менеджера' }).click();
    await owner.tab.getByText('Ответственный назначен.').waitFor();
    const manager = await login('demo_manager', 'local-crm-preview', { width: 1280, height: 900 });
    await manager.tab.goto(manager.url('section=deal&deal_id=1'));
    await manager.tab.getByRole('heading', { name: 'Сделка №1' }).waitFor();
    check(await manager.tab.getByRole('button', { name: 'Назначить менеджера' }).count() === 0, 'Manager assignment control leaked');

    const book = async (type, time) => {
      await manager.tab.getByLabel('Тип выезда').selectOption(type);
      await manager.tab.getByLabel('Исполнитель').selectOption('22');
      await manager.tab.getByLabel('Дата и время (Москва)').fill(day + 'T' + time);
      await manager.tab.getByRole('button', { name: 'Назначить выезд' }).click();
    };
    await book('measure', '10:00');
    await manager.tab.getByText('Выезд добавлен в календарь.').waitFor();
    await book('install', '10:30');
    await manager.tab.getByRole('alert').getByText(/Выезд не назначен/).waitFor();
    await book('install', '11:00');
    await manager.tab.getByText('Выезд добавлен в календарь.').waitFor();

    const field = await login('demo_field', 'local-crm-preview', { width: 360, height: 800 });
    await field.tab.goto(field.url('section=calendar&day=' + day));
    const measure = field.tab.getByRole('link', { name: /10:00 · Замер/ });
    await measure.waitFor();
    check(await field.tab.getByRole('link', { name: /11:00 · Монтаж/ }).isVisible(), 'Adjacent visit is missing');
    await field.tab.screenshot({ path: 'docs/screenshots/stage4-crm-calendar.png' });
    const visit = new URL(await measure.getAttribute('href'), base).searchParams;
    await measure.click();
    await field.tab.getByText('Тестовая улица, 29', { exact: true }).waitFor();
    check(await field.tab.getByRole('link', { name: /Открыть сделку/ }).count() === 0, 'Deal link exposed to field role');
    check(await field.tab.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Visit wraps outside mobile viewport');
    await field.tab.screenshot({ path: 'docs/screenshots/stage4-crm-mobile-visit.png', fullPage: true });
    await field.tab.getByLabel(/Фото JPEG/).setInputFiles('examples/ceiling-3d/photos/float.webp');
    await field.tab.getByLabel('Размеры и заметки').fill('Контрольный замер, 4 на 5 м.');
    await field.tab.getByRole('button', { name: 'Отметить выполненным' }).click();
    await field.tab.getByText('Выезд отмечен выполненным.').waitFor();
    const photo = 'section=visit&task_id=' + visit.get('task_id') + '&photo=1';
    const image = await field.tab.request.get(field.url(photo));
    check(image.ok() && image.headers()['content-disposition']?.startsWith('attachment;'), 'Assigned worker cannot download photo');
    const other = await login('demo_other', 'local-crm-preview', { width: 360, height: 800 });
    await other.tab.goto(other.url('section=calendar&day=' + day));
    await other.tab.getByText('Выездов на этот день нет.').waitFor();
    const foreign = await other.tab.request.get(other.url(photo));
    check(foreign.status() === 404 && !(await foreign.text()).includes('Тестовая улица'), 'Foreign visit attachment exposed');
    return { assignment: 'manager', overlap: 'refused', mobile: 'photo saved', foreignPhoto: 404 };
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
}
