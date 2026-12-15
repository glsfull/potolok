// Run in Playwright MCP against the closed staging site with the credential broker.
async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin } = await grant.json();
  const base = 'https://naketano.ru/staging/';
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 900 }, httpCredentials: { ...basic, origin: new URL(base).origin },
  });
  const tab = await context.newPage();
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
    tab.setDefaultTimeout(7500);
    adminPage.search = new URLSearchParams({ route: 'extension/module/np_landing', user_token: token });
    const path = 'dlya-biznesa/ofisy/';
    const url = base + path;
    const visitor = await context.newPage();
    const status = async expected => {
      const response = await context.request.get(url);
      if (response.status() !== expected) throw new Error('Unexpected public status');
    };
    const listed = async expected => {
      for (const map of ['sitemap-pages.xml', 'karta-sayta/']) {
        const response = await context.request.get(base + map);
        if (!response.ok() || (await response.text()).includes(url) !== expected) throw new Error('Unexpected listing');
      }
    };
    step = 'unused cluster';
    await tab.goto(adminPage.href);
    const row = tab.locator('tr').filter({ hasText: path });
    if (!(await row.innerText()).includes('Создать')) throw new Error('Needs unused cluster');
    await row.locator('a').click();
    const save = async () => {
      await tab.getByRole('button', { name: 'Сохранить', exact: true }).click();
      await tab.getByRole('status').filter({ hasText: 'Страница сохранена.' }).waitFor();
    };
    step = 'draft';
    const values = {
      title: 'Потолки для офиса', h1: 'Натяжные потолки для офиса', meta_title: 'Потолки для офиса — проверка F4',
      meta_description: 'Как выбрать освещение и полотно для рабочих мест и переговорной.',
      intro: 'Начните с плана рабочих мест. Расположение столов подскажет, где нужны светильники и как избежать бликов на мониторах.',
      text: 'Нанесите на план перегородки и выходы вентиляции. Оставьте доступ к оборудованию над полотном.',
      gallery: 'lighting-720.webp | Пример размещения светильников',
      table: 'Матовые потолки | от 319 ₽/м²', faq: 'Когда согласовать свет? | До монтажа полотна.',
      links: '/ceny/ | Все цены',
    };
    for (const [key, value] of Object.entries(values)) await tab.locator('#np-' + key).fill(value);
    const order = ['gallery','text','table','faq','reviews','calculator','form','links'];
    for (const [i, key] of order.entries()) await tab.locator('#order-' + key).fill(String(i + 1));
    await save();
    await status(404);
    await listed(false);
    step = 'noindex';
    await tab.locator('[name=status]').check();
    await save();
    await status(200);
    await listed(false);
    step = 'publish';
    await tab.locator('[name=robots]').check();
    await save();
    await listed(true);
    for (const width of [390, 1440]) {
      step = 'render ' + width;
      await visitor.setViewportSize({ width, height: 900 });
      const price = visitor.waitForResponse(r => r.url().endsWith('route=api/np/calculator') && r.ok());
      await visitor.goto(url);
      await price;
      const markup = await visitor.locator('script[type="application/ld+json"]').allTextContents();
      if (!markup.some(json => json.includes('BreadcrumbList') && json.includes('FAQPage'))) throw new Error('Markup');
      if (width === 390) await visitor.getByRole('button', { name: 'Только необходимые' }).click();

      if (await visitor.locator('link[rel=canonical]').getAttribute('href') !== url ||
          await visitor.locator('h1').innerText() !== values.h1 ||
          !(await visitor.locator('#calc').count()) || !(await visitor.locator('#content form').count()) ||
          !await visitor.locator('figure img').evaluate(img => img.naturalWidth > 0) ||
          await visitor.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error('Layout');
      await visitor.screenshot({path: 'docs/screenshots/issue-29-landing-' + width + '.jpg', type: 'jpeg', quality: 84});
      await visitor.locator('#content details summary').first().click();
    }
    step = 'withdraw';
    await tab.locator('[name=status]').uncheck();
    await save();
    await status(404);
    await listed(false);
    return { passed: true };
  } catch {
    return { failed: step };
  } finally { await context.close(); }
}
