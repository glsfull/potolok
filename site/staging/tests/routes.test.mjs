// Проверки карты маршрутов (docs/stage-2/marshruty.json), эталонной маршрутизации
// (site/staging/lib/routes.mjs) и спецификации API (docs/stage-2/api.openapi.json).
// Запуск: node --test site/staging/tests/routes.test.mjs
// Без зависимостей. Сверяет маршруты с ТЗ 2.3.3 и с контрактом форм docs/stage-2/formy-i-celi.json.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { slugify, normalizeUrl, matchRoute, SLUG_RE, SLUG_MAX_LENGTH, TRANSLIT } from '../lib/routes.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const readJson = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));

const MAP = readJson('docs/stage-2/marshruty.json');
const FORMS = readJson('docs/stage-2/formy-i-celi.json');
const API = readJson('docs/stage-2/api.openapi.json');
const TZ = readFileSync(join(ROOT, 'docs/TZ.md'), 'utf8');
const ROUTES = MAP.routes;
const byId = new Map(ROUTES.map((r) => [r.id, r]));

/** Все примеры маршрута: example + examples[]. */
function examplesOf(route) {
  return [...new Set([route.example, ...(route.examples ?? [])])];
}

/** Число уровней пути без служебного хвоста page/N/. */
function depth(path) {
  return path.replace(/page\/\d+\/$/, '').split('/').filter(Boolean).length;
}

// ---------------------------------------------------------------------------
// slugify

test('slugify: примеры ТЗ 2.2.4', () => {
  assert.equal(slugify('Натяжные потолки на кухню'), 'natyazhnye-potolki-na-kuhnyu');
  assert.equal(slugify('Парящий потолок'), 'paryashchiy-potolok');
  assert.equal(slugify('Бесщелевые'), 'besshchelevye');
  assert.equal(slugify('Звёздное небо'), 'zvezdnoe-nebo');
  assert.equal(slugify('Подъезд'), 'podezd');
  assert.equal(slugify('Съёмка объекта'), 'semka-obekta');
  assert.equal(slugify('Цены и смета'), 'ceny-i-smeta');
  assert.equal(slugify('Уход и ремонт'), 'uhod-i-remont');
  assert.equal(slugify('Свет: линии / треки'), 'svet-linii-treki');
  assert.equal(slugify('  ЖК «Люблинский парк», 2025 '), 'zhk-lyublinskiy-park-2025');
  assert.equal(slugify('Ремонт — без пыли!!!'), 'remont-bez-pyli');
  assert.equal(slugify(''), '');
});

test('slugify: результат всегда валидный slug не длиннее 80 символов', () => {
  const long = 'Какой натяжной потолок лучше выбрать для кухни, если плита газовая и нужна вытяжка '.repeat(3);
  const s = slugify(long);
  assert.ok(s.length <= SLUG_MAX_LENGTH, `длина ${s.length}`);
  assert.match(s, SLUG_RE);
  for (const sample of ['Матовые', 'Тканевые', 'Чёрные', 'Щ-Ъ-Ь', 'ПВХ или тканевые', 'С фотопечатью']) {
    const out = slugify(sample);
    assert.match(out, SLUG_RE, sample);
  }
});

test('translit: таблица в marshruty.json совпадает с routes.mjs', () => {
  for (const [ru, lat] of Object.entries(TRANSLIT)) {
    assert.equal(MAP.translit[ru], lat, `буква ${ru}`);
  }
});

// ---------------------------------------------------------------------------
// normalizeUrl

test('normalizeUrl: 301 сразу на итоговый адрес', () => {
  const cases = [
    ['/Vidy/Matovye', '/vidy/matovye/'],
    ['/vidy//matovye/', '/vidy/matovye/'],
    ['/kontakty', '/kontakty/'],
    ['/index.php', '/'],
    ['/index.php?route=common/home', '/'],
    ['/index.php?route=common/home&utm_source=yandex', '/?utm_source=yandex'],
    ['/index.php?route=information/contact', '/kontakty/'],
    ['/blog/page/1/', '/blog/'],
    ['/blog/?page=3', '/blog/page/3/'],
    ['/blog/montazh/?page=2', '/blog/montazh/page/2/'],
    ['/portfolio/?page=1', '/portfolio/'],
    ['http://www.natyazhnyye-potolki.ru/Kontakty', 'https://natyazhnyye-potolki.ru/kontakty/'],
    ['https://www.natyazhnyye-potolki.ru/', 'https://natyazhnyye-potolki.ru/'],
  ];
  for (const [from, to] of cases) {
    const r = normalizeUrl(from);
    assert.equal(r.redirect, true, from);
    assert.equal(r.status, 301, from);
    assert.equal(r.location, to, from);
    // Итоговый адрес уже нормализован: цепочек редиректов нет.
    assert.equal(normalizeUrl(to).redirect, false, `${to} (повторная нормализация)`);
  }
});

test('normalizeUrl: без редиректа', () => {
  for (const url of [
    '/', '/kontakty/', '/vidy/matovye/', '/robots.txt', '/sitemap-blog.xml',
    '/vidy/matovye/?utm_source=yandex&yclid=1', '/portfolio/?type=paryashchie&room=kuhnya',
    '/blog/page/2/', '/admin/index.php?route=common/login', '/image/catalog/logo.png',
    'https://natyazhnyye-potolki.ru/uslugi/',
  ]) {
    const r = normalizeUrl(url);
    assert.equal(r.redirect, false, `${url}: ${r.reasons}`);
    assert.equal(r.location, null, url);
  }
});

test('normalizeUrl: index.php?route=… с ID и API', () => {
  const page = normalizeUrl('/index.php?route=product/product&product_id=42');
  assert.equal(page.redirect, false);
  assert.equal(page.needsLookup, true, 'страница с ID ищется в seo_url (PHP)');
  for (const url of ['/index.php?route=api/np/lead', '/index.php?route=api/np/autoblog/article&id=5', '/index.php?route=extension/feed/google_sitemap']) {
    const r = normalizeUrl(url);
    assert.equal(r.redirect, false, url);
    assert.equal(r.needsLookup, false, url);
  }
  // Штатный маршрут с лишними параметрами не угадываем — пусть решает PHP.
  assert.equal(normalizeUrl('/index.php?route=common/home&foo=1').redirect, false);
});

test('normalizeUrl: канонический хост для зеркал', () => {
  const r = normalizeUrl('https://natyazhnye-potolki.ru/vidy/', { canonicalHost: 'natyazhnyye-potolki.ru' });
  assert.equal(r.location, 'https://natyazhnyye-potolki.ru/vidy/');
});

test('redirects[] из marshruty.json воспроизводятся normalizeUrl', () => {
  const concrete = MAP.redirects.filter((r) => r.layer === 'np_redirects' && !r.from.includes('{'));
  assert.ok(concrete.length >= 8, 'примеров редиректов меньше 8');
  for (const r of concrete) {
    const out = normalizeUrl(r.from);
    assert.equal(out.status, r.status, r.from);
    assert.equal(out.location, r.to, r.from);
  }
});

// ---------------------------------------------------------------------------
// Таблица маршрутов

test('marshruty.json: id и шаблоны уникальны, поля на месте', () => {
  const ids = new Set();
  const patterns = new Set();
  for (const r of ROUTES) {
    for (const key of ['id', 'pattern', 'template', 'module', 'example']) {
      assert.ok(r[key] !== undefined && r[key] !== '', `${r.id}: нет поля ${key}`);
    }
    assert.equal(typeof r.indexable, 'boolean', `${r.id}: indexable`);
    assert.ok(!ids.has(r.id), `дубль id ${r.id}`);
    assert.ok(!patterns.has(r.pattern), `дубль pattern ${r.pattern}`);
    ids.add(r.id);
    patterns.add(r.pattern);
    if (!r.indexable) assert.match(r.robots, /noindex/, `${r.id}: неиндексируемый без noindex`);
    if (r.indexable) assert.equal(r.robots, 'index, follow', r.id);
  }
});

test('каждый пример маршрута первым совпадает со своим маршрутом', () => {
  for (const r of ROUTES) {
    for (const ex of examplesOf(r)) {
      const m = matchRoute(ex, ROUTES);
      assert.ok(m, `${ex}: не найден маршрут`);
      assert.equal(m.route.id, r.id, `${ex}: ожидался ${r.id}, совпал ${m.route.id}`);
    }
  }
});

test('примеры: строчные, ≤ 3 уровней, со слешем на конце (кроме файлов), нормализованы', () => {
  for (const r of ROUTES) {
    for (const ex of examplesOf(r)) {
      assert.equal(ex, ex.toLowerCase(), `${ex}: верхний регистр`);
      assert.match(ex, /^\/[a-z0-9\-/.]*$/, `${ex}: недопустимые символы`);
      assert.ok(depth(ex) <= MAP.defaults.max_depth, `${ex}: больше ${MAP.defaults.max_depth} уровней`);
      if (r.file) assert.ok(!ex.endsWith('/'), `${ex}: файл со слешем`);
      else assert.ok(ex.endsWith('/'), `${ex}: нет слеша на конце`);
      assert.equal(normalizeUrl(ex).redirect, false, `${ex}: пример не нормализован`);
      for (const seg of ex.split('/').filter(Boolean)) {
        if (!r.file) assert.match(seg, SLUG_RE, `${ex}: сегмент ${seg}`);
        assert.ok(seg.length <= SLUG_MAX_LENGTH, `${ex}: сегмент длиннее ${SLUG_MAX_LENGTH}`);
      }
    }
  }
});

test('известные slug (params.known) совпадают со своим маршрутом', () => {
  for (const r of ROUTES) {
    for (const [name, spec] of Object.entries(r.params ?? {})) {
      for (const slug of spec.known ?? spec.enum ?? []) {
        const path = r.pattern.replace(`{${name}}`, slug);
        if (path.includes('{')) continue;
        const m = matchRoute(path, ROUTES);
        assert.equal(m?.route.id, r.id, `${path}: ожидался ${r.id}, совпал ${m?.route.id}`);
      }
    }
  }
});

test('пагинация и фильтры: служебные адреса разбираются правильно', () => {
  assert.equal(matchRoute('/blog/page/2/', ROUTES).route.id, 'blog_page');
  assert.equal(matchRoute('/blog/montazh/page/12/', ROUTES).route.id, 'blog_kategoriya_page');
  assert.equal(matchRoute('/portfolio/page/3/', ROUTES).route.id, 'portfolio_page');
  // page/1 не маршрут: его снимает 301.
  assert.equal(matchRoute('/blog/page/1/', ROUTES), null);
  // slug «page» зарезервирован.
  assert.equal(matchRoute('/blog/page/', ROUTES), null);
  assert.equal(matchRoute('/portfolio/page/', ROUTES), null);
  // Фильтры — query, маршрут тот же.
  const f = matchRoute('/portfolio/?type=paryashchie&room=kuhnya', ROUTES);
  assert.equal(f.route.id, 'portfolio');
  const withFilters = byId.get('portfolio').query.with_filters;
  assert.equal(withFilters.robots, 'noindex, follow');
  assert.equal(withFilters.canonical, '/portfolio/');
  // Категория блога раньше статьи.
  assert.equal(matchRoute('/blog/osveshchenie/', ROUTES).route.id, 'blog_kategoriya');
  // Четыре уровня без page/N — не маршрут.
  assert.equal(matchRoute('/blog/osveshchenie/kak-vybrat/', ROUTES), null);
  assert.equal(matchRoute('/vidy/matovye/extra/', ROUTES), null);
});

test('formy-i-celi.json: каждая страница попадает в маршрут с тем же template', () => {
  assert.ok(FORMS.pages.length >= 11);
  for (const page of FORMS.pages) {
    const m = matchRoute(page.url, ROUTES);
    assert.ok(m, `${page.id} ${page.url}: нет маршрута`);
    assert.equal(m.route.template, page.id, `${page.url}: template ${m.route.template}, ожидался ${page.id}`);
    assert.equal(MAP.templates_prototypes[page.id], page.file.replace(/^.*\//, ''), `${page.id}: прототип`);
  }
});

test('прототипы: у маршрутов указаны файлы из 11 шаблонов, файлы существуют', () => {
  const files = new Set(Object.values(MAP.templates_prototypes));
  assert.equal(files.size, 11);
  for (const r of ROUTES) {
    if (r.file) continue;
    assert.ok(files.has(r.prototype), `${r.id}: прототип ${r.prototype}`);
    if (r.prototype_match === 'exact') assert.equal(MAP.templates_prototypes[r.template], r.prototype, r.id);
  }
  const dir = join(ROOT, 'site/prototypes');
  if (existsSync(dir)) {
    for (const f of files) assert.ok(existsSync(join(dir, f)), `нет site/prototypes/${f}`);
  }
});

test('ТЗ 2.3.3: каждый URL из списка страниц находит маршрут', () => {
  const start = TZ.indexOf('### 2.3.3.');
  const end = TZ.indexOf('### 2.3.4.', start);
  assert.ok(start > 0 && end > start, 'раздел 2.3.3 не найден');
  const urls = [...new Set([...TZ.slice(start, end).matchAll(/`([^`]+)`/g)].map((m) => m[1]))]
    .filter((u) => u.startsWith('/') && !u.includes('{') && !u.includes('#'));
  assert.ok(urls.length >= 90, `найдено только ${urls.length} URL`);
  const covered = new Set(ROUTES.flatMap(examplesOf));
  for (const url of urls) {
    const m = matchRoute(url, ROUTES);
    assert.ok(m, `${url}: нет маршрута`);
    assert.notEqual(m.route.id, 'stranica', `${url}: попал в запасной маршрут stranica`);
    assert.ok(covered.has(url), `${url}: нет среди example/examples`);
  }
});

// ---------------------------------------------------------------------------
// OpenAPI

function resolvePointer(doc, ref) {
  assert.ok(ref.startsWith('#/'), `внешний $ref ${ref}`);
  return ref.slice(2).split('/').reduce((node, key) => {
    const k = key.replace(/~1/g, '/').replace(/~0/g, '~');
    return node && Object.prototype.hasOwnProperty.call(node, k) ? node[k] : undefined;
  }, doc);
}

function collectRefs(node, out = [], path = '#') {
  if (Array.isArray(node)) node.forEach((v, i) => collectRefs(v, out, `${path}/${i}`));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === '$ref' && typeof v === 'string') out.push([path, v]);
      else collectRefs(v, out, `${path}/${k}`);
    }
  }
  return out;
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const operations = Object.entries(API.paths).flatMap(([p, item]) =>
  METHODS.filter((m) => item[m]).map((m) => ({ path: p, method: m, op: item[m] })));

test('OpenAPI: версия 3.0.x, серверы прод и staging', () => {
  assert.match(API.openapi, /^3\.0\.\d+$/);
  assert.ok(API.info?.title && API.info?.version);
  assert.match(API.info.description, /index\.php\?route=api\/np\//);
  const urls = API.servers.map((s) => s.url);
  assert.ok(urls.includes('https://natyazhnyye-potolki.ru'));
  assert.ok(urls.includes('https://naketano.ru/staging'));
  assert.match(API.servers.find((s) => s.url.includes('staging')).description, /Basic-auth/);
});

test('OpenAPI: все $ref и discriminator.mapping разрешаются', () => {
  const refs = collectRefs(API);
  assert.ok(refs.length > 50);
  for (const [where, ref] of refs) assert.notEqual(resolvePointer(API, ref), undefined, `${where}: ${ref}`);
  for (const [name, schema] of Object.entries(API.components.schemas)) {
    for (const ref of Object.values(schema.discriminator?.mapping ?? {})) {
      assert.notEqual(resolvePointer(API, ref), undefined, `${name}: ${ref}`);
    }
  }
});

test('OpenAPI: у каждой операции есть ответы, успешный код и уникальный operationId', () => {
  assert.ok(operations.length >= 20);
  const ids = new Set();
  for (const { path, method, op } of operations) {
    const where = `${method.toUpperCase()} ${path}`;
    assert.match(path, /^\/api\/np\//, where);
    const codes = Object.keys(op.responses ?? {});
    assert.ok(codes.length > 0, `${where}: нет responses`);
    assert.ok(codes.some((c) => /^[23]\d\d$/.test(c)), `${where}: нет успешного ответа`);
    for (const c of codes) {
      const resp = op.responses[c].$ref ? resolvePointer(API, op.responses[c].$ref) : op.responses[c];
      assert.ok(resp?.description, `${where} ${c}: нет description`);
    }
    assert.ok(op.operationId, `${where}: нет operationId`);
    assert.ok(!ids.has(op.operationId), `дубль operationId ${op.operationId}`);
    ids.add(op.operationId);
    assert.ok(op.summary && op.description, `${where}: нет описания`);
    if (/^\/api\/np\/crm\//.test(path)) assert.equal(op['x-scope'], 'crm-v1', `${where}: x-scope`);
    // Параметры пути объявлены.
    const params = [...(API.paths[path].parameters ?? []), ...(op.parameters ?? [])]
      .map((p) => (p.$ref ? resolvePointer(API, p.$ref) : p));
    for (const [, name] of path.matchAll(/\{([a-z_]+)\}/g)) {
      assert.ok(params.some((p) => p.in === 'path' && p.name === name && p.required), `${where}: нет параметра ${name}`);
    }
  }
});

test('OpenAPI: обязательные методы ТЗ на месте', () => {
  const has = (m, p) => assert.ok(API.paths[p]?.[m], `нет ${m.toUpperCase()} ${p}`);
  has('post', '/api/np/lead');
  has('get', '/api/np/csrf');
  has('post', '/api/np/autoblog/article');
  has('get', '/api/np/autoblog/article/{article_id}');
  has('patch', '/api/np/autoblog/article/{article_id}');
  has('get', '/api/np/autoblog/links');
  has('get', '/api/np/autoblog/prices');
  has('post', '/api/np/crm/call');
  has('get', '/api/np/crm/kanban');
  has('get', '/api/np/crm/deal/{deal_id}');
  has('post', '/api/np/crm/deal/{deal_id}/stage');
  has('get', '/api/np/crm/calendar');
  has('post', '/api/np/crm/visit/{visit_id}');
  const lead = API.paths['/api/np/lead'].post;
  for (const code of ['200', '403', '422', '429']) assert.ok(lead.responses[code], `lead: нет ${code}`);
  assert.ok(lead.requestBody.content['application/x-www-form-urlencoded']);
  assert.ok(lead.requestBody.content['multipart/form-data']);
  const article = API.paths['/api/np/autoblog/article'].post;
  for (const code of ['200', '201', '401', '409']) assert.ok(article.responses[code], `article: нет ${code}`);
  assert.deepEqual(article.security, [{ bearerAuth: [] }]);
  const status = API.components.schemas.AutoblogArticleCreate.properties.status;
  assert.deepEqual(status.enum, ['draft', 'review'], 'через API нельзя публиковать');
  for (const s of ['bearerAuth', 'crmSession', 'telephonyToken']) assert.ok(API.components.securitySchemes[s], s);
});

test('OpenAPI: form_id совпадает с контрактом форм', () => {
  const formIds = FORMS.forms.map((f) => f.id);
  const schemas = API.components.schemas;
  assert.deepEqual(schemas.FormId.enum, formIds);
  const lead = schemas.LeadRequest;
  assert.equal(lead.discriminator.propertyName, 'form_id');
  assert.deepEqual(Object.keys(lead.discriminator.mapping), formIds);
  assert.equal(lead.oneOf.length, formIds.length);
  // Скрытые поля.
  const hidden = schemas.LeadHidden.properties;
  for (const h of FORMS.hidden_fields) assert.ok(hidden[h], `нет скрытого поля ${h}`);
  // Поля и обязательность по каждой форме.
  for (const form of FORMS.forms) {
    const own = schemas[`LeadForm_${form.id}`].allOf.find((s) => !s.$ref);
    assert.deepEqual(own.properties.form_id.enum, [form.id]);
    const names = [...form.fields.map((f) => f.name), ...(form.hidden ?? [])];
    for (const n of names) assert.ok(own.properties[n], `${form.id}: нет поля ${n}`);
    const required = form.fields.filter((f) => f.required).map((f) => f.name);
    for (const n of required) assert.ok(own.required.includes(n), `${form.id}: ${n} должно быть required`);
    for (const n of own.required) {
      assert.ok(n === 'form_id' || required.includes(n) || (form.hidden ?? []).includes(n), `${form.id}: лишнее required ${n}`);
    }
  }
});

test('OpenAPI: маршруты страниц и API не пересекаются', () => {
  // API ходит только через index.php?route=…, ни один ЧПУ-маршрут не начинается с /api/.
  for (const r of ROUTES) assert.ok(!r.pattern.startsWith('/api/'), r.id);
  for (const p of Object.keys(API.paths)) {
    const real = `/index.php?route=${p.slice(1).replace(/\/\{[a-z_]+\}/g, '')}`;
    const n = normalizeUrl(real);
    assert.equal(n.redirect, false, real);
    assert.equal(n.needsLookup, false, real);
  }
});
