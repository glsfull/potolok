// Playwright MCP browser_run_code_unsafe: filename=experiments/issue28-production.playwright.js.
async (page) => {
  const origin = 'https://natyazhnyye-potolki.ru';
  const scene = '/potolok-v-razreze/';
  const floating = '/index.php?route=information/information&information_id=15';
  const retired = [
    '/dizajn/', '/dizajn/site/design/maketi/glavnaya.html',
    '/prototip/', '/prototip/crm/', '/prototip/3d/ceiling-3d/',
    '/image/catalog/demo/apple_logo.jpg',
  ];
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const visit = async (path) => {
    const response = await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    check(response?.ok(), `${path}: HTTP ${response?.status()}`);
  };
  const ready = () => page.locator('html[data-ready="true"]').waitFor({ state: 'attached' });
  const legacyStatuses = {};
  for (const path of retired) {
    const response = await page.request.get(origin + path, { maxRedirects: 0 });
    legacyStatuses[path] = response.status();
    check([404, 410].includes(response.status()), `${path}: HTTP ${response.status()}`);
  }
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(origin + '/dizajn/', { waitUntil: 'domcontentloaded' });
  await page.screenshot({
    path: 'docs/screenshots/issue-28-production-layouts-after.jpg', type: 'jpeg', quality: 76,
  });

  await visit('/');
  await page.getByRole('link', { name: 'Открыть 3D-примерочную', exact: true }).click();
  await ready();
  check(new URL(page.url()).pathname === scene, 'Ссылка с главной ведёт на новый адрес примерочной');
  check(await page.locator('html').getAttribute('data-mode') === 'photo', 'Открывается режим фото');
  await page.locator('#ceiling3d').evaluate((section) => {
    scrollTo({ top: section.offsetTop + innerHeight * 0.4, behavior: 'instant' });
  });
  await page.locator('#photo img').first().evaluate((image) => image.decode());
  const light = page.locator('#photo .is-active [data-code="spot"][aria-hidden="false"]').first();
  await light.focus();
  await page.keyboard.press('Enter');
  const card = page.getByRole('dialog', { name: /^Точечный светильник/ });
  await card.waitFor();
  await page.screenshot({
    path: 'docs/screenshots/issue-28-production-scene.jpg', type: 'jpeg', quality: 76,
  });
  const details = await card.getByRole('link', { name: 'Подробнее' }).getAttribute('href');
  const service = await page.request.get(new URL(details, page.url()).href);
  check(service.ok(), 'Страница освещения из карточки доступна');
  await card.getByRole('link', { name: 'Рассчитать потолок' }).click();
  await page.waitForURL(/#calc$/);
  const area = page.getByRole('spinbutton', { name: 'Площадь, м²', exact: true });
  const total = page.locator('[data-np-calc-total]');
  await area.fill('24');
  const firstTotal = await total.innerText();
  await area.fill('48');
  check(/\d/.test(firstTotal) && await total.innerText() !== firstTotal, 'Сумма меняется при изменении площади');

  await visit(floating);
  await page.getByRole('link', { name: '«Потолок в разрезе»' }).click();
  await ready();
  check(new URL(page.url()).pathname === scene, 'Ссылка со страницы парящих потолков ведёт в примерочную');
  await page.getByRole('link', { name: 'Вызвать замерщика' }).click();
  await page.waitForURL(/#zamer$/);
  await page.locator('#zamer form input[type="tel"]').waitFor();
  await page.locator('.np-hero').getByRole('link', { name: 'Вызвать замерщика' }).click();
  await page.getByRole('dialog', { name: 'Вызвать замерщика' }).waitFor();

  await visit(scene + '?mode=2d');
  await ready();
  check(await page.locator('.flat__img').count() === 5, '2D-режим показывает пять узлов');
  await page.locator('.flat__img').first().evaluate((image) => image.decode());
  await visit(scene + '?mode=3d');
  await ready();
  await page.locator('#viewport canvas').waitFor();

  const assets = '/catalog/view/theme/potolki/image/';
  for (const file of ['works/floating-1.webp', 'msd/fire-km4-ideal.pdf']) {
    const response = await page.request.get(origin + assets + file);
    check(response.ok(), `Рабочий файл ${file}: HTTP ${response.status()}`);
  }
  return { legacyStatuses, sceneModes: ['photo', '2D', '3D'], calculation: 'ok', measurementForm: 'ok' };
}
