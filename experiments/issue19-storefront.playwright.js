// Playwright MCP browser_run_code_unsafe: filename=experiments/issue19-storefront.playwright.js.
// Запустите локальный сервер experiments/issue19-storefront.mjs перед проверкой.
async (page) => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  const base = 'http://127.0.0.1:8765/';
  await page.goto(base);
  const header = page.getByRole('banner');
  const menu = header.getByRole('navigation', { name: 'Главное меню' });
  check(await menu.isVisible(), 'На широком экране главное меню видно без раскрытия');
  check(await header.getByRole('link', { name: 'Рассчитать', exact: true }).isVisible(), 'Кнопка «Рассчитать» остаётся в шапке боевой десктопной версии');
  await menu.getByRole('link', { name: 'Цены', exact: true }).hover();
  check(await menu.getByRole('link', { name: 'Калькулятор', exact: true }).isVisible(), 'Калькулятор доступен из меню «Цены»');

  const hero = page.locator('.np-hero');
  const image = hero.locator('img');
  await image.evaluate((img) => img.decode());
  await page.evaluate(() => document.fonts.ready);
  check(await hero.locator('.np-hero__tagline').innerText() === 'Натянем так, что жена будет довольна.', 'Подзаголовок должен совпадать с выбранным макетом');
  const titleLines = () => hero.getByRole('heading', { level: 1 }).evaluate((heading) => {
    const range = document.createRange();
    range.selectNodeContents(heading);
    return range.getClientRects().length;
  });
  check(await titleLines() === 3, 'На 1440 px заголовок макета занимает три строки');
  check(await image.evaluate((img) => img.clientWidth === innerWidth), 'Фото должно занимать всю ширину первого экрана');
  await hero.getByRole('link', { name: 'Рассчитать стоимость' }).click();
  check(page.url().endsWith('#calc'), 'Кнопка первого экрана должна вести к калькулятору');

  const area = page.getByRole('spinbutton', { name: 'Площадь, м²', exact: true });
  const slider = page.getByRole('slider', { name: /Площадь/ });
  await area.fill('24');
  check(await slider.inputValue() === '24', 'Ползунок должен отражать введённую площадь');
  await slider.press('ArrowRight');
  check(await area.inputValue() === '24.5', 'Клавиши ползунка должны менять площадь');
  await area.fill('24');
  await page.getByLabel('Количество углов').fill('6');
  await page.getByLabel('Периметр, м').fill('18');
  await page.getByRole('radio', { name: /Глянцевое MSD/ }).check();
  const total = page.locator('[data-np-calc-total]');
  const amount = async () => Number((await total.innerText()).replace(/\D/g, ''));
  check(await amount() === 25468, 'Цена при бетонных стенах должна совпадать с прайсом');
  await page.getByRole('radio', { name: 'Кафель' }).check();
  check(await amount() === 31102, 'Цена должна учитывать кафель');
  await page.getByRole('checkbox', { name: /Высота более 3 м/ }).check();
  check(await amount() === 35767, 'Цена должна учитывать высоту более 3 м');
  await page.getByText('Детализация', { exact: true }).click();
  const lines = page.locator('[data-np-calc-lines]');
  check(await lines.locator('li').count() > 0, 'В детализации должны появляться строки сметы');
  await page.getByRole('link', { name: 'Вызвать замерщика по расчёту' }).click();
  check(page.url().endsWith('#np-calc-phone'), 'Смета должна вести к телефону формы расчёта');
  const phone = page.locator('#np-calc-phone');
  check(await phone.evaluate((input) => document.activeElement === input), 'Ссылка должна переводить фокус на телефон');

  await page.route('**/index.php?route=api/np/lead', (route) => route.fulfill({ json: { ok: false, message: 'Тест повторной отправки' } }));
  await phone.fill('89161234567');
  await page.locator('#np-calc-consent').check();
  const submit = page.getByRole('button', { name: 'Отправить расчёт' });
  const send = async () => {
    const request = page.waitForRequest((req) => req.method() === 'POST' && req.url().endsWith('route=api/np/lead'));
    await submit.click();
    const body = (await request).postData();
    await page.getByText('Тест повторной отправки').waitFor();
    return (field, value) => body.includes(`name="${field}"\r\n\r\n${value}\r\n`);
  };
  const withEstimate = await send();
  for (const [field, value] of Object.entries({ calc_area: '24', calc_wall: 'tile', calc_height_over_3m: '1', calc_estimate: '35767' })) {
    check(withEstimate(field, value), `Заявка должна содержать ${field}=${value}`);
  }
  await area.fill('501');
  check(await total.innerText() === '—' && await lines.locator('li').count() === 0, 'При площади более 500 м² старая смета должна очищаться');
  const noEstimate = await send();
  for (const field of ['calc_area', 'calc_wall', 'calc_height_over_3m', 'calc_estimate']) {
    check(noEstimate(field, ''), `Повторная заявка должна очищать ${field}`);
  }

  const actions = page.getByRole('navigation', { name: 'Быстрые действия' });
  const burger = header.getByRole('button', { name: 'Меню', exact: true });
  const contacts = header.locator('.np-bar__contacts');
  const telegram = contacts.getByRole('link', { name: 'Telegram', exact: true });
  const whatsapp = contacts.getByRole('link', { name: 'WhatsApp', exact: true });
  const call = contacts.locator('.np-phone');
  for (const width of [320, 359, 360, 399, 400, 439, 440, 549, 550, 629, 630, 767, 768, 991, 992, 1440]) {
    await page.setViewportSize({ width, height: 740 });
    check(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), `Горизонтальная прокрутка при ${width} px`);
    check(await actions.getByRole('link', { name: 'Позвонить' }).isVisible() === (width < 992), `Граница показа панели при ${width} px`);
    check(await header.locator('.np-topbar').isVisible() === (width >= 992), `Отдельная верхняя строка при ${width} px`);
    check(await contacts.isVisible() === (width < 992), `Мобильные контакты в шапке при ${width} px`);
    if (width >= 992) continue;
    check(!(await menu.isVisible()), `Исходное состояние мобильного меню при ${width} px`);
    check(await header.evaluate(element => element.getBoundingClientRect().height) === 64, `Один ряд высотой 64 px при ${width} px`);
    check(await call.isVisible() === (width >= 440), `Телефон в верхнем ряду при ${width} px`);
    const row = [header.locator('.np-logo')];
    if (width >= 440) row.push(call);
    row.push(telegram, whatsapp, burger);
    const boxes = await Promise.all(row.map(item => item.boundingBox()));
    check(boxes.every(box => box && box.x >= 0 && box.x + box.width <= width), `Элементы шапки должны помещаться в экран при ${width} px`);
    const center = box => box.y + box.height / 2;
    check(boxes.every(box => Math.abs(center(boxes[0]) - center(box)) <= 1), `Логотип, мессенджеры и меню должны стоять в одной строке при ${width} px`);
    check(boxes.slice(1).every((box, i) => boxes[i].x + boxes[i].width <= box.x), `Элементы стоят в порядке чтения, без перекрытий, с меню справа при ${width} px`);
    check(boxes.slice(1).every(box => box.height >= 44 && box.width >= 36), `Области нажатия в шапке при ${width} px`);
    check(await call.getAttribute('href') === 'tel:+79969771843', 'Телефон в шапке должен открывать набор номера');
    if (width >= 440) {
      const numberBox = await call.locator('.np-phone__number').boundingBox();
      check(width < 630 ? numberBox.width === 1 : numberBox.width > 100, `Телефон целиком отображается от 630 px (${width} px)`);
    }
    const title = await header.locator('.np-logo__text b').evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return [...range.getClientRects()].map(rect => rect.right);
    });
    check(title.length === 1 && title[0] <= boxes[1].x, `Название должно целиком помещаться перед контактами при ${width} px`);
  }
  await page.setViewportSize({ width: 440, height: 740 });
  for (const [link, href, icon] of [[telegram, 'https://t.me/+79969771843', '#np-i-tg'], [whatsapp, 'https://wa.me/79969771843', '#np-i-wa']]) {
    check(await link.getAttribute('href') === href, `Неверная ссылка мессенджера: ${href}`);
    check(await link.locator('svg').isVisible() && await link.locator('use').getAttribute('href') === icon, `Значок ${icon} должен быть видимым`);
    await link.click({ trial: true });
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('http://127.0.0.1:8765/');
  await page.evaluate(() => document.fonts.ready);
  check(await titleLines() === 2, 'На 360 px заголовок макета занимает две строки');
  const price = await hero.locator('.np-price').boundingBox();
  const panel = await actions.boundingBox();
  check(price && panel && price.y + price.height <= panel.y, 'Цена должна быть видна над мобильной панелью');
  for (const [width, height] of [[320, 568], [360, 740], [440, 740]]) {
    await page.setViewportSize({ width, height });
    check(!(await menu.isVisible()), 'На телефоне меню свёрнуто до нажатия кнопки');
    const closedButton = await burger.boundingBox();
    await burger.click();
    const openButton = await burger.boundingBox();
    check(closedButton.y === openButton.y, 'При открытии меню верхний ряд не смещается');
    check(await menu.getByRole('link', { name: '+7 (996) 977-18-43', exact: true }).isVisible(), 'Полный номер телефона виден в меню');
    check(await menu.getByText('Шоурум: Люблинская, 141 (м. Люблино)').isVisible(), 'Адрес шоурума виден в меню');
    check(await telegram.isVisible() && await whatsapp.isVisible(), 'Мессенджеры остаются в верхнем ряду при открытом меню');
    await menu.getByRole('link', { name: 'Контакты', exact: true }).click({ trial: true });
    await page.keyboard.press('Escape');
    check(!(await menu.isVisible()) && await burger.getAttribute('aria-expanded') === 'false', 'Escape должен закрывать главное меню');
    check(await burger.evaluate((button) => document.activeElement === button), 'После Escape фокус возвращается на кнопку меню');
  }
  check(await actions.getByRole('link', { name: 'Позвонить' }).getAttribute('href') === 'tel:+79969771843', 'Телефон должен открывать набор номера');
  const write = actions.getByText('Написать', { exact: true });
  await write.click();
  check(await actions.getByRole('link', { name: 'Telegram' }).isVisible() && await actions.getByRole('link', { name: 'WhatsApp' }).isVisible(), 'Панель должна предлагать оба мессенджера');
  await page.keyboard.press('Escape');
  check(!(await actions.getByRole('link', { name: 'Telegram' }).isVisible()), 'Escape должен закрывать список мессенджеров');
  await actions.getByRole('link', { name: 'Рассчитать' }).click();
  check(page.url().endsWith('#calc'), 'Мобильная панель должна вести к калькулятору');
  const measure = actions.getByRole('link', { name: 'Замерщик' });
  await measure.click();
  await page.getByRole('dialog').waitFor();
  await page.keyboard.press('Escape');
  check(!(await page.getByRole('dialog').isVisible()), 'Окно замерщика должно закрываться по Escape');
  await page.waitForFunction(() => document.activeElement?.textContent === 'Замерщик');

  await page.goto(`${base}index.php?route=common/home#works`);
  const works = page.locator('#works');
  check(await works.locator('details').count() === 16, 'На главной должно быть 16 групп работ');
  check(await works.getByRole('img', { includeHidden: true }).count() === 47, 'Должны быть доступны все 47 разных фотографий');
  const matte = works.getByText('Матовые потолки (3)', { exact: true });
  await matte.click();
  const photo = matte.locator('..').getByRole('img').first();
  await photo.evaluate((img) => img.decode());
  await photo.click();
  check(new URL(page.url()).pathname.endsWith('/works/matte-1.webp'), 'Миниатюра открывает крупное фото');
  await page.goto(`${base}index.php?route=information/information&information_id=11`);
  check(await header.evaluate(node => node.offsetHeight) === 64, 'На внутренней странице шапка в одну строку');
  check(await telegram.isVisible() && await whatsapp.isVisible(), 'Мессенджеры видны на внутренней странице');
  const related = page.locator('.np-related-works');
  check(await related.getByRole('img').count() === 3, 'На странице матовых потолков три соответствующих фото');
  await page.goto(`${base}index.php?route=information/information&information_id=8#msd`);
  const documents = page.locator('#msd');
  check(await documents.getByRole('link').count() === 4, 'В списке четыре действующих документа и протокола');
  await documents.getByText('Архив документов').click();
  check(await documents.getByRole('link', { name: /срок истёк/ }).isVisible(), 'Истёкшая декларация отмечена в архиве');
  for (const link of await documents.getByRole('link').all()) {
    const url = await link.evaluate(node => node.href);
    const response = await page.request.get(url);
    check(response.ok() && response.headers()['content-type'] === 'application/pdf', `Документ должен открываться: ${url}`);
  }
  return 'Шапка, первый экран, калькулятор, повторная заявка, мобильная панель, 47 фотографий и пять PDF прошли проверку';
}
