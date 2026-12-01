// Маршрутизация ЧПУ сайта natyazhnyye-potolki.ru (ТЗ 2.2.4, карта 2.3.3).
//
// Эталонная реализация на JS без зависимостей. Источник правды по маршрутам —
// docs/stage-2/marshruty.json; правила описаны в docs/stage-2/marshruty.md.
// PHP-модуль np_router (ocStore 3.0.3.7, PHP 7.4) повторяет эту логику 1:1:
//   slugify()      -> np_router::slugify()       (тот же словарь, та же обрезка до 80 символов);
//   normalizeUrl() -> np_redirects::normalize()  (один 301 сразу на итоговый адрес, без цепочек);
//   matchRoute()   -> np_router::match()         (порядок маршрутов важен: первый совпавший выигрывает).
// Тесты: node --test site/staging/tests/routes.test.mjs — те же кейсы переносятся в PHPUnit.

/** Таблица транслитерации ТЗ 2.2.4 (ё = е, ъ и ь не пишутся). */
export const TRANSLIT = Object.freeze({
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
});

export const SLUG_MAX_LENGTH = 80;
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DEFAULT_PARAM_RE = '[a-z0-9]+(?:-[a-z0-9]+)*';

/**
 * Русская строка -> slug по таблице ТЗ 2.2.4.
 * Совпадает с кодом n8n (узел «Slug»): та же таблица, всё кроме [a-z0-9] -> «-», обрезка до 80.
 * @param {string} ru
 * @param {{maxLength?: number}} [opts]
 */
export function slugify(ru, opts = {}) {
  const max = opts.maxLength ?? SLUG_MAX_LENGTH;
  const lower = String(ru ?? '').toLowerCase();
  let out = '';
  for (const ch of lower) out += Object.prototype.hasOwnProperty.call(TRANSLIT, ch) ? TRANSLIT[ch] : ch;
  out = out.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (out.length > max) out = out.slice(0, max).replace(/-+$/g, '');
  return out;
}

/** Штатные маршруты ocStore без параметров -> ЧПУ (для 301 с index.php?route=…). */
export const OC_ROUTE_REDIRECTS = Object.freeze({
  'common/home': '/',
  'information/contact': '/kontakty/',
  'information/sitemap': '/karta-sayta/',
  'blog/latest': '/blog/',
  'product/search': '/search/',
});

/** Базовые адреса, у которых есть пагинация вида …/page/N/. */
const PAGINATED_BASE_RE = /^\/(?:blog\/(?:[a-z0-9-]+\/)?|portfolio\/)$/;
/** Технические пути ocStore, которые нормализатор не трогает. */
const PASSTHROUGH_RE = /^\/(?:admin|image|catalog|system|storage)(?:\/|$)/i;
/** Последний сегмент с расширением — это файл: слеш не добавляется. */
const FILE_RE = /\/[^/]+\.[a-z0-9]{1,5}$/i;

/**
 * Нормализация входящего URL по ТЗ 2.2.4 п. 4–6.
 * Возвращает один 301 сразу на итоговый адрес (без цепочек редиректов).
 * Метки UTM/yclid/openstat не трогаются: дубли снимают Clean-param и canonical.
 * Старые slug (таблица np_redirects) и index.php?route=… с ID разрешаются в PHP по БД: needsLookup = true.
 *
 * @param {string} url абсолютный (https://host/path?query) или относительный (/path?query)
 * @param {{canonicalHost?: string}} [opts]
 * @returns {{redirect: boolean, status: 301|null, location: string|null, reasons: string[], needsLookup?: boolean}}
 */
export function normalizeUrl(url, opts = {}) {
  const canonicalHost = opts.canonicalHost ?? null;
  const reasons = [];
  let absolute = false;
  let scheme = 'https';
  let host = '';
  let rest = String(url);

  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)(.*)$/i.exec(rest);
  if (m) {
    absolute = true;
    scheme = m[1].toLowerCase();
    host = m[2].toLowerCase();
    rest = m[3] || '/';
    if (scheme === 'http') { scheme = 'https'; reasons.push('https'); }
    if (host.startsWith('www.')) { host = host.slice(4); reasons.push('www'); }
    if (canonicalHost && host !== canonicalHost) { host = canonicalHost; reasons.push('host'); }
    if (m[2] !== m[2].toLowerCase() && !reasons.includes('www')) reasons.push('host-case');
  }

  const hashAt = rest.indexOf('#');
  const hash = hashAt >= 0 ? rest.slice(hashAt) : '';
  if (hashAt >= 0) rest = rest.slice(0, hashAt);
  const qAt = rest.indexOf('?');
  let path = qAt >= 0 ? rest.slice(0, qAt) : rest;
  const params = new URLSearchParams(qAt >= 0 ? rest.slice(qAt + 1) : '');
  if (!path.startsWith('/')) path = '/' + path;

  const build = () => {
    const q = params.toString();
    const rel = path + (q ? '?' + q : '') + hash;
    return absolute ? `${scheme}://${host}${rel}` : rel;
  };
  const result = (extra = {}) => ({
    redirect: reasons.length > 0,
    status: reasons.length > 0 ? 301 : null,
    location: reasons.length > 0 ? build() : null,
    reasons,
    ...extra,
  });

  if (PASSTHROUGH_RE.test(path)) return result();

  // index.php и index.php?route=…
  if (/^\/index\.php$/i.test(path)) {
    const route = params.get('route') ?? params.get('_route_');
    if (!route) {
      path = '/';
      reasons.push('index.php');
    } else if (Object.prototype.hasOwnProperty.call(OC_ROUTE_REDIRECTS, route) && [...params.keys()].every((k) => k === 'route' || isTrackingParam(k))) {
      params.delete('route');
      path = OC_ROUTE_REDIRECTS[route];
      reasons.push('route');
    } else {
      // api/np/* и прочие технические маршруты отдаются как есть; страницы с ID — через seo_url в PHP.
      return result({ needsLookup: !route.startsWith('api/') && !route.startsWith('extension/feed/') });
    }
  }

  if (/\/{2,}/.test(path)) { path = path.replace(/\/{2,}/g, '/'); reasons.push('double-slash'); }
  if (path !== path.toLowerCase()) { path = path.toLowerCase(); reasons.push('lowercase'); }

  const isFile = FILE_RE.test(path);
  if (!isFile && !path.endsWith('/')) { path += '/'; reasons.push('trailing-slash'); }

  // Пагинация: /blog/page/1/ -> /blog/; ?page=N -> /…/page/N/.
  const p1 = /^(.*\/)page\/1\/$/.exec(path);
  if (p1) { path = p1[1]; reasons.push('page-1'); }
  if (params.has('page') && PAGINATED_BASE_RE.test(path)) {
    const n = Number.parseInt(params.get('page'), 10);
    params.delete('page');
    if (Number.isInteger(n) && n >= 2) path += `page/${n}/`;
    reasons.push('page-param');
  }

  return result();
}

function isTrackingParam(k) {
  return /^(utm_[a-z]+|yclid|gclid|openstat|from|etext)$/.test(k);
}

const compiled = new WeakMap();

/** Шаблон маршрута ('/vidy/{tip}/') -> RegExp с именованными группами. */
export function compilePattern(route) {
  const cached = compiled.get(route);
  if (cached) return cached;
  const names = [];
  let src = '';
  const re = /\{([a-z_]+)\}/g;
  let last = 0;
  let mm;
  while ((mm = re.exec(route.pattern))) {
    src += escapeRe(route.pattern.slice(last, mm.index));
    const name = mm[1];
    const spec = route.params?.[name] ?? {};
    let part = DEFAULT_PARAM_RE;
    if (Array.isArray(spec.enum)) part = spec.enum.map(escapeRe).join('|');
    else if (spec.pattern) part = spec.pattern;
    src += `(?<${name}>${part})`;
    names.push(name);
    last = re.lastIndex;
  }
  src += escapeRe(route.pattern.slice(last));
  const out = { re: new RegExp(`^${src}$`), names };
  compiled.set(route, out);
  return out;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Первый маршрут из списка, которому соответствует путь.
 * Строка запроса и якорь отбрасываются. Путь должен быть уже нормализован (normalizeUrl).
 * @param {string} path
 * @param {Array<object>} routes routes[] из marshruty.json
 * @returns {{route: object, params: Record<string,string>} | null}
 */
export function matchRoute(path, routes) {
  const clean = String(path).replace(/[?#].*$/, '');
  for (const route of routes) {
    const { re, names } = compilePattern(route);
    const mm = re.exec(clean);
    if (!mm) continue;
    const params = {};
    let excluded = false;
    for (const name of names) {
      params[name] = mm.groups[name];
      const ex = route.params?.[name]?.exclude;
      if (Array.isArray(ex) && ex.includes(params[name])) excluded = true;
    }
    if (excluded) continue;
    return { route, params };
  }
  return null;
}
