// Регрессия: первый клик по «Вызвать замерщика» после ввода неполного телефона
// должен запускать проверку всей формы (раньше blur показывал ошибку телефона,
// кнопка съезжала вниз и клик терялся).
// Запуск: через Playwright MCP browser_run_code (filename) при поднятом
//   NP_STUB_CONFIG=… php -S 127.0.0.1:8090 -t site/stub/public_html
// До исправления: ["", "Проверьте номер…", "", ""]; после — ошибки имени, телефона и согласия.
async (page) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('http://127.0.0.1:8090/');
  await page.locator('#lead-phone').fill('916 12');
  const btn = page.locator('#zamer button[type=submit]');
  await btn.scrollIntoViewIfNeeded();
  const box = await btn.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  const errs = await page.locator('.field__error').allTextContents();
  const ok = Boolean(errs[0]) && Boolean(errs[1]) && Boolean(errs[3]);
  return { ok, errs };
}
