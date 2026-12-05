// Локальная витрина для Playwright. NODE_PATH должен указывать на установленный пакет twig.
// node experiments/issue19-storefront.mjs /путь/к/статике-ocStore [/путь/к/теме-potolki]
// В каталоге статики — catalog/view/javascript/ и catalog/view/theme/default/ из ocStore.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES } from '../site/production/pages/pages.mjs';

const { twig } = createRequire(import.meta.url)('twig');
const theme = process.argv[3] ? resolve(process.argv[3]) : fileURLToPath(new URL('../site/staging/theme/potolki/', import.meta.url));
const stock = resolve(process.argv[2]);
const themeUrl = '/catalog/view/theme/potolki/';
const base = 'http://127.0.0.1:8765/';
const data = {
  base, lang: 'ru', direction: 'ltr', title: 'Натяжные потолки в Москве',
  name: 'Натяжные потолки', home: base, og_url: base,
  contact: 'index.php?route=information/contact', telephone: '+7 (996) 977-18-43',
};
const template = async (name, id) => twig({
  id,
  allowInlineIncludes: true,
  rethrow: true,
  data: await readFile(resolve(theme, 'template', name), 'utf8'),
});
for (const name of ['lead_form', 'works', 'related_works', 'msd']) {
  await template(`np/${name}.twig`, `potolki/template/np/${name}.twig`);
}
const header = (await template('common/header.twig')).render(data);
const footer = (await template('common/footer.twig')).render(data);
const html = (await template('common/home.twig')).render({ ...data, header, footer });
const information = await template('information/information.twig');
const types = {
  '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2',
  '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
};

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, base);
  const route = searchParams.get('route');
  if (pathname === '/' || route === 'common/home') {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(html);
    return;
  }
  if (pathname === '/index.php' && route === 'information/information') {
    const page = PAGES.find(({ id }) => id === Number(searchParams.get('information_id')));
    if (!page) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(information.render({ ...data, header, footer, heading_title: page.h1, description: page.html }));
    return;
  }
  const root = pathname.startsWith(themeUrl) ? theme : stock;
  const relative = root === theme ? pathname.slice(themeUrl.length) : pathname.slice(1);
  const path = resolve(root, relative);
  try {
    if (!path.startsWith(resolve(root) + sep) || !types[extname(path)]) {
      res.writeHead(404).end();
      return;
    }
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(8765, '127.0.0.1', () => console.log(base));
