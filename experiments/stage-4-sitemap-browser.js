// Run in Playwright MCP after starting stage-4-browser-auth.py.
async (page) => {
  const response = await page.context().request.post('http://127.0.0.1:25291/basic-auth');
  const credentials = await response.json();
  const origin = 'https://naketano.ru';
  const base = `${origin}/staging/`;
  const results = [];

  for (const [width, columns] of [[360, 1], [1440, 3]]) {
    const context = await page.context().browser().newContext({
      httpCredentials: { ...credentials, origin }, viewport: { width, height: 800 }, reducedMotion: 'reduce',
    });
    try {
      await context.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort());
      const browser = await context.newPage();
      await browser.goto(`${base}kontakty/`, { waitUntil: 'domcontentloaded' });
      const consent = browser.getByRole('button', { name: 'Только необходимые', exact: true });
      await consent.click();
      await consent.waitFor({ state: 'hidden' });
      const footerLink = browser.locator('footer').getByRole('link', { name: 'Карта сайта', exact: true });
      const sitemap = new URL(await footerLink.getAttribute('href'), base).href;
      if (sitemap !== `${base}karta-sayta/`) throw new Error('Footer must link to the canonical sitemap');
      const visit = await browser.goto(sitemap, { waitUntil: 'domcontentloaded' });
      if (visit.status() !== 200 || browser.url() !== sitemap) throw new Error('Canonical sitemap is unavailable');

      const navigation = browser.getByRole('navigation', { name: 'Карта сайта', exact: true });
      await navigation.waitFor();
      const crumbs = await browser.locator('.breadcrumb li').allTextContents();
      if (crumbs.map(text => text.trim()).join(' / ') !== 'Главная / Карта сайта') throw new Error('Unexpected breadcrumbs');
      const layout = await navigation.evaluate(element => ({
        columns: Array.from(element.children).filter(section => section.offsetTop === element.firstElementChild.offsetTop).length,
        overflow: document.documentElement.scrollWidth > innerWidth,
      }));
      if (layout.columns !== columns || layout.overflow) throw new Error(`Unexpected sitemap layout at ${width}px`);
      const links = navigation.getByRole('link');
      const count = await links.count();
      if (count < 36) throw new Error('Sitemap omits published pages');
      if (width === 360) {
        await browser.evaluate(() => scrollTo(0, 0));
        await browser.screenshot({ path: 'docs/screenshots/issue-29-sitemap-after.jpg', type: 'jpeg', quality: 84 });
      }

      const articlePath = 'blog/svetovye-linii-v-natyazhnom-potolke/';
      const articleLink = navigation.locator(`a[href="${base + articlePath}"]`);
      const article = await browser.goto(await articleLink.getAttribute('href'), { waitUntil: 'domcontentloaded' });
      if (article.status() !== 200 || browser.url() !== base + articlePath) throw new Error('Article link is unavailable');
      results.push({ width, columns, count });
    } finally {
      await context.close();
    }
  }
  return results;
}
