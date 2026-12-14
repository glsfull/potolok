async (page) => {
  const grant = await page.request.post('http://127.0.0.1:25291/staging-fixture');
  if (!grant.ok()) throw new Error('Local test credentials were unavailable');
  const { basic, admin, fixture } = await grant.json();
  const context = await page.context().browser().newContext({
    viewport: { width: 390, height: 844 },
    httpCredentials: { ...basic, origin: 'https://naketano.ru' },
  });
  const tab = await context.newPage();
  const base = 'https://naketano.ru/staging/';
  const reviews = new URL('otzyvy/', base);
  const reviewText = 'Синтетическая запись для проверки формы и модерации на закрытом стенде.';
  const reply = 'Тестовый ответ компании';
  let step = 'open review form';
  tab.setDefaultTimeout(7500);
  try {
    await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
    if (!fixture.resume) {
      await tab.goto(reviews.href, { waitUntil: 'domcontentloaded' });
      const consent = tab.getByRole('button', {name:'Только необходимые', exact:true});
      if (await consent.isVisible()) await consent.click();
      const csrf = await tab.locator('input[name="csrf"]').inputValue();
      const publicForm = { author_name: fixture.name, rating: '2', text: reviewText };
      step = 'refuse missing consent and invalid token';
      const refused = await tab.request.post(reviews.href, { form: { ...publicForm, csrf } });
      if (refused.status() !== 422) throw new Error('Missing consent was accepted');
      const invalid = await tab.request.post(reviews.href, {form: {...publicForm, consent_publish: '1', csrf: 'invalid'}});
      if (invalid.status() !== 403) throw new Error('Invalid request token was accepted');

      step = 'submit a synthetic review with a photo';
      await tab.getByLabel('Имя', {exact:true}).fill(fixture.name);
      await tab.locator('#review-rating').selectOption('2');
      await tab.locator('#review-text').fill(reviewText);
      await tab.locator('#review-photos').setInputFiles({
        name: 'review-test.png', mimeType: 'image/png', buffer: Buffer.from(fixture.image, 'base64'),
      });
      await tab.locator('[name="consent_publish"]').check();
      await tab.getByRole('button', { name: 'Отправить отзыв' }).click();
      await tab.locator('#review-form [role="status"]').waitFor();
      if (await tab.getByText(fixture.name, { exact: true }).count()) throw new Error('Pending review was made public');
      await tab.locator('#review-form').screenshot({path:'docs/screenshots/issue-29-reviews-after.jpg', type:'jpeg', quality:82, animations:'disabled'});

    }
    step = 'native moderation with a private photo';
    await tab.setViewportSize({ width: 1440, height: 900 });
    step = 'sign in to moderation';
    await tab.goto(admin.url, { waitUntil: 'domcontentloaded' });
    await tab.locator('input[name="username"]').fill(admin.username);
    await tab.locator('input[name="password"]').fill(admin.password);
    await tab.locator('button[type="submit"]').click();
    const token = new URL(tab.url()).searchParams.get('user_token');
    if (!token) throw new Error('No ocStore session');
    step = 'open moderation queue';
    const moderation = new URL('index.php', admin.url.replace(/\/?$/, '/'));
    moderation.search = new URLSearchParams({ route: 'extension/module/np_reviews', user_token: token });
    await tab.goto(moderation.href, { waitUntil: 'domcontentloaded' });
    await tab.getByRole('link', {name:fixture.name, exact:true}).click();
    step = 'open synthetic review in admin';
    const id = new URL(tab.url()).searchParams.get('review_id');
    if (!id) throw new Error('No review ID');
    const photo = new URL('index.php', base);
    photo.search = new URLSearchParams({ route:'information/np_reviews/photo', review_id:id, n:'0' });
    step = 'check pending image on public route';
    if ((await tab.request.get(photo.href)).status() !== 404) throw new Error('Pending photo was public');
    step = 'preview the image in admin';
    const privatePhoto = tab.getByRole('img', {name: 'Фото 1', exact:true});
    await privatePhoto.waitFor();
    const endpoint = new URL(await privatePhoto.getAttribute('src'), tab.url());
    step = 'read the converted image in admin';
    const photoResponse = await tab.request.get(endpoint.href);
    if (photoResponse.headers()['content-type'] !== 'image/webp') throw new Error('Admin photo was not converted');
    step = 'publish the review and reply';
    await tab.locator('#review-status').selectOption('published');
    step = 'enter the company reply';
    await tab.locator('#review-answer').fill(reply);
    step = 'submit the moderator form';
    await tab.getByRole('button', {name:'Сохранить', exact:true}).click();
    step = 'confirm moderation outcome';
    await tab.getByText('Отзыв сохранён.', {exact:true}).waitFor();
    step = 'capture the moderator view';
    await tab.locator('#content > .container-fluid').last().screenshot({
      path:'docs/screenshots/issue-29-reviews-moderation.jpg', type:'jpeg', quality:81, animations:'disabled',
    });

    step = 'public list, reply, filtering and photo delivery';
    await tab.setViewportSize({ width: 390, height: 844 });
    await tab.goto(reviews.href, { waitUntil: 'domcontentloaded' });
    const result = tab.getByRole('article').filter({ hasText: fixture.name });
    await result.getByText(reply, { exact: true }).waitFor();
    const publicPhoto = await tab.request.get(photo.href);
    const bytes = await publicPhoto.body();
    if (publicPhoto.status() !== 200 || publicPhoto.headers()['content-type'] !== 'image/webp'
        || bytes.toString('ascii', 8, 12) !== 'WEBP') throw new Error('Missing public WebP');
    const retainsWidth = await tab.locator('#content').evaluate(main => main.scrollWidth <= main.clientWidth + 1);
    if (!retainsWidth) throw new Error('Review grid overflows on mobile');
    await tab.locator('#review-stars').selectOption('5');
    await tab.getByRole('button', {name:'Применить'}).click();
    if (await result.count()) throw new Error('Filter included the wrong rating');
    await tab.locator('#review-stars').selectOption('2');
    await tab.getByRole('button', {name:'Применить'}).click();
    await result.getByText(reply, {exact:true}).waitFor();
    await result.screenshot({path:'docs/screenshots/issue-29-reviews-published.jpg', type:'jpeg', quality:84});
    return { consent:422, invalidToken:403, pendingPhoto:404, publishedPhoto:200, width:390, id:Number(id) };
  } catch {
    throw new Error(`Review test failed at ${step}`);
  } finally {
    await context.close();
  }
}
