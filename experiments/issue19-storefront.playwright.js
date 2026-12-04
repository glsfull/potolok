// Playwright MCP browser_run_code_unsafe: filename=experiments/issue19-storefront.playwright.js.
// Запустите локальный сервер experiments/issue19-storefront.mjs перед проверкой.
async (page) => {
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:8765/');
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
  for (const width of [320, 359, 360, 439, 440, 549, 550, 767, 768, 991, 992, 1440]) {
    await page.setViewportSize({ width, height: 740 });
    check(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), `Горизонтальная прокрутка при ${width} px`);
    check(await actions.getByRole('link', { name: 'Позвонить' }).isVisible() === (width < 992), `Граница показа панели при ${width} px`);
    check(await header.locator('.np-topbar').isVisible() === (width >= 992), `Отдельная верхняя строка при ${width} px`);
    if (width >= 992) continue;
    const call = header.getByRole('link', { name: '+7 (996) 977-18-43', exact: true });
    const boxes = await Promise.all([header.locator('.np-logo').boundingBox(), burger.boundingBox(), call.boundingBox()]);
    check(boxes.every(box => box && box.x >= 0 && box.x + box.width <= width), `Элементы шапки должны помещаться в экран при ${width} px`);
    const [logo, button, phoneButton] = boxes;
    const center = box => box.y + box.height / 2;
    check([button, phoneButton].every(box => Math.abs(center(logo) - center(box)) <= 1), `Логотип, телефон и меню должны стоять в одной строке при ${width} px`);
    check(logo.x + logo.width <= button.x && button.x + button.width <= phoneButton.x, `Элементы шапки перекрываются при ${width} px`);
    check(button.height >= 44 && phoneButton.height >= 44 && button.width >= 44 && phoneButton.width >= 44, `Кнопки шапки должны иметь области нажатия 44 × 44 px при ${width} px`);
    check(await call.getAttribute('href') === 'tel:+79969771843', 'Телефон в шапке должен открывать набор номера');
    const numberBox = await call.locator('.np-phone__number').boundingBox();
    check(width < 440 ? numberBox.width === 1 : numberBox.width > 100 && numberBox.x + numberBox.width <= width,
      `На 440 px и шире номер целиком виден в шапке, на узких экранах остаётся значок телефона (${width} px)`);
    const title = await header.locator('.np-logo__text b').evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return [...range.getClientRects()].map(rect => rect.right);
    });
    check(title.length === 1 && title[0] <= button.x, `Название должно целиком помещаться перед кнопками при ${width} px`);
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
    for (const name of ['Telegram', 'WhatsApp']) {
      const link = menu.getByRole('link', { name, exact: true });
      check(await link.isVisible(), `В меню должна быть ссылка ${name}`);
      const contrast = await link.evaluate((element) => {
        const { color, backgroundColor } = getComputedStyle(element);
        const luminance = (rgb) => rgb.match(/\d+/g).slice(0, 3).map((value) => {
          const channel = Number(value) / 255;
          return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
        }).reduce((sum, channel, index) => sum + channel * [.2126, .7152, .0722][index], 0);
        const [low, high] = [luminance(color), luminance(backgroundColor)].sort((a, b) => a - b);
        return (high + .05) / (low + .05);
      });
      check(contrast >= 4.5, `Контраст подписи ${name} в мобильном меню ниже 4,5:1`);
    }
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
  return 'Шапка, первый экран, калькулятор, повторная заявка и мобильная панель прошли проверку';
}
