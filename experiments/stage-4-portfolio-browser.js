// Run in Playwright MCP after opening the local Basic and admin credential broker.
async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Provide Basic and admin credentials through the local broker');
  const { basic, admin } = await grant.json();
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const adminBase = `${admin.url.replace(/\/$/, '')}/index.php`;
  const context = await page.context().browser().newContext({
    viewport: { width: 1280, height: 900 }, httpCredentials: { ...basic, origin },
  });
  await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
  const tab = await context.newPage();
  tab.setDefaultTimeout(7500);
  let step = 'admin login';
  const prefix = 'f4-portfolio-browser';
  const name = 'Синтетический проект F4 · кухня со световыми линиями';
  const photos = 'site/staging/theme/potolki/image/works/';
  const projects = new Set();
  let primary;
  try {
    await tab.goto(`${adminBase}?route=common/login`);
    await tab.locator('input[name=username]').fill(admin.username);
    await tab.locator('input[name=password]').fill(admin.password);
    await tab.locator('button[type=submit]').click();
    step = 'open installed module';
    await tab.locator('#menu-np-portfolio a').click();
    await tab.getByRole('heading', { name: 'Портфолио', exact: true }).waitFor();
    const listing = tab.url();
    const edit = id => `${listing}&project_id=${id}`;
    const revision = () => tab.locator('input[name=updated_at]').inputValue().catch(() => '');
    const adminPost = async (id, fields) => {
      const response = await context.request.post(edit(id), { multipart: fields, maxRedirects: 0 });
      if (response.status() === 302) {
        const target = new URL(response.headers().location, adminBase);
        return { status: 302, id: Number(target.searchParams.get('project_id')) };
      }
      return { status: response.status(), body: await response.text() };
    };
    const required = { title: name, task_text: 'Проверить публикацию проекта на стенде.',
      solution_text: 'Установлен контур с одной световой линией.', materials: 'Сатиновое полотно и алюминиевый профиль.' };
    step = 'new project form';
    await tab.getByRole('link', { name: 'Добавить проект' }).click();
    const form = tab.locator('form[enctype="multipart/form-data"]');
    await form.getByLabel('Название', { exact: true }).fill(name);
    await form.getByLabel('ЧПУ', { exact: true }).fill(prefix);
    await form.getByLabel('Район или ЖК без номера дома и квартиры').fill('Дом 12');
    const save = form.getByRole('button', { name: 'Сохранить', exact: true });
    await save.click();
    await tab.getByRole('alert').filter({ hasText: 'Укажите только название района или ЖК без номера дома и квартиры.' }).waitFor();

    step = 'draft and photos';
    await form.getByLabel('Район или ЖК без номера дома и квартиры').fill('Проверочный район');
    await form.getByLabel('Задача', { exact: true }).fill(required.task_text);
    await form.getByLabel('Решение', { exact: true }).fill(required.solution_text);
    await form.getByLabel('Материалы', { exact: true }).fill(required.materials);
    await form.getByLabel('Площадь, м²', { exact: true }).first().fill('24');
    await form.getByLabel('Стоимость, ₽', { exact: true }).fill('42000');
    await form.getByLabel('Длительность, дней', { exact: true }).fill('1');
    step = 'project type';
    await form.locator('input[name="type[]"][value="15"]').check();
    step = 'project room';
    await form.locator('input[name="room[]"][value="21"]').check();
    step = 'project lighting';
    await form.locator('input[name="light[]"][value="1"]').check();
    await form.getByRole('checkbox', { name: 'Показывать на главной', exact: true }).check();
    step = 'prepare bulk upload';
    await form.locator('input[name="photos[]"]').setInputFiles([`${photos}floating-1.webp`, `${photos}kitchen-1.webp`]);
    await form.getByText('Выбрано файлов: 2').waitFor();
    await form.locator('[data-project-upload]').screenshot({ path: 'docs/screenshots/issue-29-portfolio-admin.jpg', type: 'jpeg', quality: 76 });
    step = 'save draft with two photos';
    await save.click();
    const saved = await Promise.race([
      tab.getByRole('status').filter({ hasText: 'Проект сохранён.' }).waitFor().then(() => true),
      tab.getByRole('alert').waitFor().then(() => false),
    ]);
    if (!saved) {
      const error = await tab.getByRole('alert').textContent();
      const known = ['Фотографии', 'Проект не сохранился', 'Файл', 'Укажите', 'Выберите'];
      step += ' (' + (known.find(value => error.includes(value)) || 'validation') + ')';
    }
    await tab.getByRole('status').filter({ hasText: 'Проект сохранён.' }).waitFor();
    primary = Number(new URL(tab.url()).searchParams.get('project_id'));
    if (!primary) throw new Error('The saved project ID is missing');
    projects.add(primary);
    step = 'verify saved images';
    const adminImages = form.locator('[data-project-image]');
    if (await adminImages.count() !== 2) throw new Error('Bulk upload did not save two images');
    const images = await adminImages.evaluateAll(rows => rows.map(row => Number(row.dataset.projectImage)));
    const coverUrl = `${base}index.php?route=information/np_portfolio/photo&image_id=${images[0]}`;
    const projectUrl = `${base}portfolio/${prefix}/`;
    const draftStatus = (await context.request.get(projectUrl)).status();
    const draftPhoto = (await context.request.get(coverUrl)).status();
    step = `draft access (${draftStatus}/${draftPhoto})`;
    if (draftStatus !== 404 || draftPhoto !== 404) {
      throw new Error('Draft project or its photo is publicly readable');
    }

    step = 'publication';
    await context.request.post(edit(primary), { form: {
      operation: 'save', ...required, updated_at: await revision(), estimate: 'Синтетическая смета 42 000 ₽', status: '1',
    } }).then(async response => {
      if (!(await response.text()).includes('подтвердите согласие клиента')) throw new Error('Estimate could be saved without consent');
    });
    await adminImages.first().getByRole('textbox').fill('Натяжной потолок после монтажа');
    await adminImages.first().getByRole('radio', { name: 'Обложка' }).check();
    await adminImages.nth(1).getByRole('textbox').fill('Кухня до монтажа');
    await adminImages.nth(1).getByRole('combobox').selectOption('before');
    await form.locator('input[name="calc[area]"]').fill('24');
    await form.locator('input[name="calc[spotLight]"]').fill('3');
    await form.locator('select[name="calc[canvas]"]').selectOption('satin');
    await form.locator('select[name="calc[profile]"]').selectOption('floating');
    await form.getByRole('checkbox', { name: 'Опубликован', exact: true }).check();
    await save.click();
    await tab.getByRole('status').filter({ hasText: 'Проект сохранён.' }).waitFor();
    const published = await context.request.get(coverUrl);
    if (published.status() !== 200 || published.headers()['content-type'] !== 'image/webp') throw new Error('Published cover was not served as WebP');
    const denied = await adminPost(primary, { operation: 'delete', confirm_delete: '1' });
    if (denied.status !== 200 || !denied.body.includes('Снимите проект с публикации')) throw new Error('Published project could be deleted');

    step = 'catalog and AJAX filters';
    await tab.setViewportSize({ width: 390, height: 812 });
    await tab.goto(`${base}portfolio/`);
    const essential = tab.getByRole('button', { name: 'Только необходимые', exact: true });
    if (await essential.isVisible()) await Promise.all([tab.waitForEvent('load'), essential.click()]);
    const card = tab.locator('.np-project-card').filter({ hasText: name });
    await card.getByRole('link', { name }).waitFor();
    const cover = card.locator('img');
    await cover.evaluate(node => node.decode());
    if (!(await card.innerText()).includes('Парящие потолки')) throw new Error('Ceiling type was not attached');
    await tab.locator('[data-project-filter] summary').filter({ hasText: 'Тип потолка' }).click();
    await tab.getByRole('checkbox', { name: 'Парящие потолки', exact: true }).check();
    await tab.getByRole('checkbox', { name: 'Матовые потолки', exact: true }).check();
    await tab.getByRole('button', { name: 'Применить' }).click();
    await tab.waitForURL(url => url.searchParams.getAll('type[]').length === 2);
    await card.getByRole('link', { name }).waitFor();
    const filtered = await context.request.get(tab.url());
    const filteredHtml = await filtered.text();
    if (!filteredHtml.includes('noindex,follow') || !filteredHtml.includes(`<link href="${base}portfolio/" rel="canonical"`)) {
      throw new Error('Filtered catalog has incorrect indexing metadata');
    }
    await tab.getByRole('link', { name: 'Сбросить', exact: true }).click();
    await tab.waitForURL(`${base}portfolio/`);
    await tab.locator('[data-project-filter] details[open] summary').click();
    await tab.setViewportSize({ width: 390, height: 1500 });
    await tab.locator('main').screenshot({ path: 'docs/screenshots/issue-29-portfolio-after.jpg', type: 'jpeg', quality: 80 });

    step = 'project detail and lightbox';
    await card.getByRole('link', { name }).click();
    await tab.waitForURL(projectUrl);
    await tab.getByRole('heading', { name, exact: true }).waitFor();
    const fits = await tab.locator('main').evaluate(main => main.scrollWidth <= main.clientWidth + 1);
    if (!fits) throw new Error('Project content overflows on mobile');
    const gallery = tab.locator('[data-project-gallery]');
    await gallery.locator('a').first().click();
    const dialog = tab.getByRole('dialog', { name: 'Фотографии проекта' });
    await dialog.getByText('После монтажа', { exact: true }).waitFor();
    await tab.keyboard.press('ArrowRight');
    await dialog.getByText('До монтажа', { exact: true }).waitFor();
    await tab.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    if (!await gallery.locator('a').first().evaluate(node => node === document.activeElement)) throw new Error('Dialog did not restore focus');
    await tab.locator('main').screenshot({ path: 'docs/screenshots/issue-29-portfolio-project.jpg', type: 'jpeg', quality: 78 });
    await tab.getByRole('link', { name: 'Хочу так же' }).click();
    await tab.locator('[data-np-calc]').waitFor();
    await tab.waitForFunction(() => document.querySelector('[data-np-calc] input[name=area]').value === '24');
    const calc = tab.locator('[data-np-calc]');
    if (await calc.locator('input[name=spotLight]').inputValue() !== '3'
      || await calc.locator('select[name=profile]').inputValue() !== 'floating'
      || !await calc.locator('input[name=canvas][value=satin]').isChecked()) throw new Error('Calculator preset did not reach the storefront');

    step = 'homepage, related landing and sitemap';
    await tab.locator('#works').getByRole('link', { name, exact: true }).waitFor();
    await tab.goto(`${base}paryashchie/`);
    await tab.getByRole('link', { name, exact: true }).waitFor();
    const sitemap = await (await context.request.get(`${base}sitemap-pages.xml`)).text();
    if (!sitemap.includes(`<loc>${projectUrl}</loc>`)) throw new Error('Published project missing from sitemap');

    step = 'restore draft and delete fixture';
    await tab.goto(edit(primary));
    await form.getByRole('checkbox', { name: 'Опубликован', exact: true }).uncheck();
    await save.click();
    await tab.getByRole('status').filter({ hasText: 'Проект сохранён.' }).waitFor();
    await tab.getByRole('checkbox', { name: 'Удалить черновик и его фотографии' }).check();
    await tab.getByRole('button', { name: 'Удалить черновик' }).click();
    await tab.getByRole('status').filter({ hasText: 'Проект удалён.' }).waitFor();
    projects.delete(primary);
    if ((await context.request.get(projectUrl)).status() !== 404 || (await context.request.get(coverUrl)).status() !== 404) {
      throw new Error('Fixture project or photo remained accessible after deletion');
    }
    return { images: 2, filters: 2, relatedLanding: true, draftPhoto: 404, publishedPhoto: 200, projectRemoved: true };
  } catch {
    throw new Error(`Portfolio browser check failed at ${step}; fixture project IDs: ${[...projects].join(', ') || 'none'}`);
  } finally {
    await context.close();
  }
}
