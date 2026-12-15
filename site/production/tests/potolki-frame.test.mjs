// Боевая витрина на default + тема potolki (задача #9, этап 2, решение заказчика 02.12.2026:
// «действовать без покупки» Unishop2; комментарий 18:51 — бренд «Натяжные потолки», многостраничный
// сайт, длинная главная с калькулятором и формами, красочный подвал). Шапка, подвал, главная, страницы
// «Информации», форма заявки и SQL с данными магазина
// (site/production/sql/potolki-frame.sql) должны говорить то же, что опубликованная заглушка:
// телефон, мессенджеры, адрес и часы — из site/stub/private/settings.php, цены «от» — из ТЗ 2.8.
// Регрессия: до каркаса боевой домен показывал демо-магазин ocStore — логотип ocStore, телефон
// 123456789, «Адрес», слайд-шоу и витрину ноутбуков на главной.
// Запуск: node --test site/production/tests/potolki-frame.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES } from '../pages/pages.mjs';
import { buildThemeMaterials, msd, works } from '../materials.mjs';
import { checkPotolkiRelease } from '../check-potolki-release.mjs';
import { DEFAULT_PRICING } from '../../../examples/calculator/calculator.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const THEME = join(ROOT, 'site/staging/theme/potolki');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const twig = (name) => read(`site/staging/theme/potolki/template/${name.includes('/') ? name : `common/${name}`}.twig`)
  .replace("{% include 'potolki/template/np/calculator.twig' %}", () => twig('np/calculator'));
const allTwig = () => readdirSync(join(THEME, 'template'), { recursive: true }).filter((x) => x.endsWith('.twig'));
const noComments = (s) => s.replace(/{#[\s\S]*?#}/g, '');

// Публичные настройки заглушки: только нужные ключи, разбор строк вида 'key' => 'value'.
const settings = read('site/stub/private/settings.php');
const cfg = (k) => {
  const m = settings.match(new RegExp(`'${k}'\\s*=>\\s*'([^']*)'`));
  assert.ok(m, `в settings.php нет ${k}`);
  return m[1];
};
const PHONE = cfg('phone'); // +79969771843
const PHONE_SHOWN = PHONE.replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 ($1) $2-$3-$4');
const FRAME_SQL = read('site/production/sql/potolki-frame.sql');
const settingValue = (key) => {
  const m = FRAME_SQL.match(new RegExp(`UPDATE \`oc_setting\` SET \`value\` = '([^']*)'\\s+WHERE \`store_id\` = 0 AND \`code\` = 'config' AND \`key\` = '${key}';`));
  return m && m[1];
};

test('шапка: логотип «Натяжные потолки», телефон из настроек магазина, мессенджеры заглушки, без корзины и кабинета демо-магазина', () => {
  const h = noComments(twig('header'));
  const body = h.slice(h.indexOf('<body>'));
  assert.match(body, /Натяжные потолки/);
  assert.match(body, /Natyazhnyye-potolki\.ru/);
  assert.match(h, /<script type="module" src="catalog\/view\/theme\/potolki\/javascript\/potolki\.js/, 'скрипт темы — модулем');
  assert.match(body, /{% set telephone_href = telephone\|replace\(/, 'телефон — из config_telephone, ссылка tel: без пробелов и скобок');
  assert.match(body, /class="np-phone" href="tel:{{ telephone_href }}"/);
  assert.ok(body.includes(`href="${cfg('telegram')}"`) && body.includes(`href="${cfg('whatsapp')}"`));
  assert.match(body, /Люблинская, 141/);
  assert.match(body, /Пн–Пт 9:00–18:00/);
  assert.match(body, /href="{{ contact }}"/);
  for (const demo of ['{{ cart }}', '{{ search }}', '{{ currency }}', '{{ language }}', '{{ menu }}', '{{ wishlist }}', '{{ checkout }}', '{{ logo }}']) {
    assert.ok(!body.includes(demo), `в шапке осталось ${demo}`);
  }
  // В <head> — по-прежнему всё, что нужно модулям ocStore.
  for (const keep of ['{% for style in styles %}', '{% for script in scripts %}', '{% for analytic in analytics %}', 'potolki.css', 'common.js']) {
    assert.ok(h.includes(keep), `в <head> пропало ${keep}`);
  }
  assert.match(h, /{% if link\.rel != 'icon' %}/, 'иконка демо-магазина (config_icon) не выводится');
});

test('этап 3: мессенджеры в верхней строке мобильной шапки, меню справа', () => {
  const header = noComments(twig('header'));
  const css = read('site/staging/theme/potolki/stylesheet/potolki.css');
  assert.match(header, /<a class="np-nav__link"[^>]*>Цены<\/a>\s*<ul class="np-drop">\s*<li>[^\n]*\n\s*<li><a href="{{ home }}#calc">Калькулятор<\/a><\/li>/);
  assert.match(header, /<a class="np-topbar__calc" href="{{ home }}#calc">Рассчитать<\/a>/);
  const [bar] = header.split('<nav class="np-nav"');
  assert.match(bar, /class="np-logo"[\s\S]*class="np-bar__contacts"[\s\S]*{{ header_messengers }}\s*<\/div>\s*<button class="np-burger"/);
  const messengers = header.match(/{% set header_messengers %}([\s\S]*?){% endset %}/)?.[1];
  assert.ok(messengers);
  for (const [service, icon, key] of [['Telegram', 'tg', 'telegram'], ['WhatsApp', 'wa', 'whatsapp']]) {
    assert.ok(messengers.includes(`href="${cfg(key)}"`));
    assert.ok(messengers.includes(`<use href="#np-i-${icon}"/></svg><span>${service}</span>`));
  }
  assert.match(header, /<nav[^>]*id="np-nav"[^>]*>\s*<div class="np-nav__contacts">\s*{% if telephone %}<a class="np-nav__phone" href="tel:{{ telephone_href }}">{{ telephone }}<\/a>{% endif %}\s*{{ header_contacts }}/);
  assert.match(css, /@media \(max-width: 991px\)\s*{\s*\.np-topbar\s*{\s*display:\s*none;/);
  assert.doesNotMatch(css, /:has\(\.np-home\)[^{]*\.(?:np-topbar|np-bar|np-logo|np-nav|np-phone|np-burger)\b/);
});

test('этап 3: проверка выкладки ловит старую главную при обновлённой внутренней странице', async () => {
  const version = '0123456789';
  const mobile = '<div class="np-bar__contacts"><a class="np-msg np-msg--tg">Telegram</a><a class="np-msg np-msg--wa">WhatsApp</a></div><button class="np-burger">';
  const request = async ({ pathname }) => {
    const v = pathname === '/' ? '049e767471' : version;
    return new Response(`<link href="catalog/view/theme/potolki/stylesheet/potolki.css?v=${v}">${mobile}`);
  };
  assert.deepEqual(await checkPotolkiRelease('https://example.test', version, request, ['/', '/info']),
    [`/: не подключена версия темы ${version}`]);
});

test('этап 3: присланные работы и документы MSD доступны на витрине', () => {
  const pages = new Set(PAGES.map(({ h1 }) => h1));
  assert.equal(works.length, 16);
  assert.equal(works.reduce((sum, [, , count]) => sum + count, 0), 47);
  for (const [slug, , count, headings] of works) {
    assert.ok(headings.every(heading => pages.has(heading)), slug);
    for (let i = 1; i <= count; i++) {
      for (const suffix of ['', '-480']) {
        const path = join(THEME, `image/works/${slug}-${i}${suffix}.webp`);
        assert.equal(readFileSync(path).toString('ascii', 8, 12), 'WEBP', path);
      }
    }
  }
  assert.equal(msd.length, 5);
  for (const [slug] of msd) {
    assert.equal(readFileSync(join(THEME, `image/msd/${slug}.pdf`)).toString('ascii', 0, 5), '%PDF-');
  }
  for (const [name, markup] of Object.entries(buildThemeMaterials())) {
    const path = join(THEME, 'template/np', name);
    assert.equal(noComments(readFileSync(path, 'utf8')).trim(), markup);
  }
  assert.match(twig('home'), /id="works"[\s\S]*?include 'potolki\/template\/np\/works.twig'/);
  assert.match(twig('home'), /id="msd"[\s\S]*?include 'potolki\/template\/np\/msd.twig'/);
  assert.match(twig('information/information'), /include 'potolki\/template\/np\/related_works.twig'/);
  assert.match(twig('np/msd'), /Архив документов[\s\S]*fire-declaration-archive[\s\S]*срок истёк 16\.02\.2026/);
});

test('подвал и главная: телефон, мессенджеры, адрес и часы — как на заглушке', () => {
  for (const name of ['footer', 'home']) {
    const t = noComments(twig(name));
    assert.ok(t.includes(`href="tel:${PHONE}"`), `${name}: tel:${PHONE}`);
    assert.ok(t.includes(PHONE_SHOWN), `${name}: ${PHONE_SHOWN}`);
    assert.ok(t.includes(cfg('telegram')) && t.includes(cfg('whatsapp')), `${name}: мессенджеры`);
    assert.ok(t.includes(cfg('hours')), `${name}: ${cfg('hours')}`);
    assert.ok(t.includes(cfg('address')), `${name}: ${cfg('address')}`);
    assert.doesNotMatch(t, /@[a-z0-9-]+\.[a-z]{2,}/i, `${name}: e-mail на витрине не публикуется`);
  }
  const f = noComments(twig('footer'));
  // «Футер сделай красочным, много ссылок»: колонки страниц сайта + документы + модальное окно заявки.
  assert.ok((f.match(/{{ info }}\d+/g) || []).length >= 25, 'в подвале ссылки на страницы сайта');
  assert.match(f, /<dialog class="np-dialog" id="np-lead-dialog"/);
  assert.match(f, /{% include 'potolki\/template\/np\/lead_form\.twig'/);
  for (const demo of ['{{ voucher }}', '{{ affiliate }}', '{{ return }}', '{{ manufacturer }}', '{{ powered }}']) assert.ok(!f.includes(demo), `в подвале осталось ${demo}`);
  assert.ok(f.includes('{% for script in scripts %}') && f.includes('{% for style in styles %}'));
  // Lighthouse heading-order: после H3 главной заголовки подвала — H2, а не H5 из default.
  assert.doesNotMatch(f, /<h[3-6][\s>]/, 'заголовки подвала — H2');
});

test('главная — длинная лента: калькулятор с формой, виды, помещения, цены «от», форма обратной связи', () => {
  const t = noComments(twig('home'));
  assert.ok(t.startsWith('{{ header }}') && t.trim().endsWith('{{ footer }}'));
  assert.ok(t.includes('{{ content_top }}') && t.includes('{{ content_bottom }}'), 'модули макета «Главная» выводятся');
  assert.match(t, /<h1>Натяжные потолки в Москве<\/h1>/);
  assert.equal((t.match(/<h1[\s>]/g) || []).length, 1, 'ровно один H1');
  for (const id of ['types', 'calc', 'rooms', 'lighting', 'process', 'prices', 'demo3d', 'geo', 'about', 'faq', 'contacts']) assert.match(t, new RegExp(`id="${id}"`), `блок #${id}`);
  // Цены «от» — из прайса калькулятора (ступень «от 100 м²»), он же — таблица np_calc_price ТЗ.
  const P = DEFAULT_PRICING;
  const rub = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  for (const [name, code] of [['Матовые', 'matte'], ['Сатиновые', 'satin'], ['Глянцевые', 'glossy'], ['Тканевые Descor', 'descor']]) {
    assert.ok(t.includes(`<b>${name}</b> <span>от ${rub(P.canvas[code].tiers[0])} ₽/м²</span>`), `${name}: от ${P.canvas[code].tiers[0]} ₽/м²`);
  }
  for (const [name, price] of [['Теневой профиль', P.profile.shadow.pricePerM], ['Парящие, профиль с LED', P.profile.floating.pricePerM], ['Световые линии', P.items.lightLineM.price], ['Двухуровневые', P.items.secondLevelM.price], ['Бесщелевые', P.profile.seamless.pricePerM]]) {
    assert.ok(t.includes(`<b>${name}</b> <span>от ${rub(price)} ₽/пог. м</span>`), `${name}: от ${price} ₽/пог. м`);
  }
  assert.ok(t.includes(`от ${cfg('price_from')} ₽/м²`), 'цена первого экрана — как на заглушке');
  // Минимальный выезд мастера или бригады — 15 000 ₽ (комментарий заказчика 02.12.2026).
  assert.equal(P.minOrder, 15000);
  assert.match(t, /Минимальный заказ — 15 000 ₽/);
  // Формы: первый экран, калькулятор, «Контакты»; все — одна форма заявки np/lead_form.
  const forms = [...t.matchAll(/{% include 'potolki\/template\/np\/lead_form\.twig' with {([^}]*)} %}/g)].map((m) => m[1]);
  assert.ok(forms.length >= 3, 'на главной не меньше трёх форм заявки');
  assert.ok(forms.some((f) => /form_id: 'calc'/.test(f)), 'форма при калькуляторе');
  assert.ok(forms.some((f) => /form_id: 'question'/.test(f)), 'форма обратной связи');
  const uids = forms.map((f) => f.match(/uid: '([a-z]+)'/)[1]);
  assert.equal(new Set(uids).size, uids.length, 'uid форм разные — id полей не повторяются');
  // Калькулятор и его форма используют одни и те же поля расчёта.
  assert.match(t, /<form class="np-calc[^"]*"[^>]*data-np-calc/);
  for (const f of ['area', 'perimeter', 'corners', 'canvas', 'profile', 'wall', 'heightOver3m', 'spotLight', 'chandelier', 'pipe']) assert.match(t, new RegExp(`name="${f}"`), `поле ${f}`);
  const reviewsInclude = /{% include 'potolki\/template\/np\/reviews_featured\.twig' with \{review_section_class: 'np-sec', review_section_title: 'Отзывы клиентов'\} %}/;
  assert.match(t, reviewsInclude, 'главная использует блок опубликованных отзывов');
  assert.match(twig('np/reviews_featured'), /^\s*{% if np_featured_reviews %}/);
  assert.doesNotMatch(t.replace(reviewsInclude, ''), /★|Отзывы|Акция|в подарок|рассрочк/i, 'без статических отзывов, акций и предложений рассрочки');
});

test('этап 3: калькулятор сохраняет все полотна и даёт прямой путь к заявке', () => {
  const home = noComments(twig('home'));
  const canvases = [...home.matchAll(/\{code: '([^']+)', title: '[^']+'(?:, photo: '[^']+')?, price: '([\d ]+)'\}/g)];
  assert.deepEqual(Object.fromEntries(canvases.map(([, code, price]) => [code, Number(price.replaceAll(' ', ''))])),
    Object.fromEntries(Object.entries(DEFAULT_PRICING.canvas).map(([code, { tiers }]) => [code, tiers[0]])));
  assert.match(home, /<input class="np-calc__range" type="range" min="1" max="500" step="0\.5"[^>]+hidden>/);
  assert.match(home, /href="#np-calc-phone"/);
  assert.match(home, /<nav class="np-home-actions"[\s\S]*href="#calc"[\s\S]*data-form="zamer"/);
});

test('форма заявки: телефон обязателен, комментарий, без e-mail; приём — api/np/lead из оверлея ocStore', () => {
  const f = noComments(twig('np/lead_form'));
  assert.match(f, /action="index\.php\?route=api\/np\/lead" method="post"/);
  assert.match(f, /type="tel" name="phone"[^>]*required/);
  assert.match(f, /<textarea[^>]*name="comment"/);
  assert.match(f, /name="website"/, 'ловушка для ботов');
  assert.match(f, /name="ts"/);
  assert.match(f, /type="checkbox" name="consent"[^>]*required/);
  assert.doesNotMatch(f, /type="email"|name="email"/, 'e-mail не спрашиваем');
  for (const p of ['catalog/controller/api/np/lead.php', 'system/library/np/leadform.php']) {
    assert.ok(statSync(join(ROOT, 'site/staging/ocstore', p)).size > 0, p);
  }
  // Каждый include формы и шаблонов темы указывает на существующий файл.
  for (const name of allTwig()) {
    const t = readFileSync(join(THEME, 'template', name), 'utf8');
    for (const [, inc] of t.matchAll(/{% include '([^']+)'/g)) {
      assert.ok(statSync(join(ROOT, 'site/staging/theme', inc)).isFile(), `${name}: include ${inc}`);
    }
  }
  // Расчёт на сайте — тот же модуль, что examples/calculator (копия в теме, без сборщика).
  assert.equal(read('site/staging/theme/potolki/javascript/calculator.js'), read('examples/calculator/calculator.mjs'), 'javascript/calculator.js — копия examples/calculator/calculator.mjs');
  assert.match(read('site/staging/theme/potolki/javascript/potolki.js'), /from '\.\/calculator\.js'/);
});

test('многостраничный сайт: ссылки шаблонов на страницы «Информации» ведут на страницы из pages.mjs', () => {
  const ids = new Set(PAGES.map((p) => p.id));
  let links = 0;
  for (const name of allTwig()) {
    const t = noComments(readFileSync(join(THEME, 'template', name), 'utf8'));
    for (const [, id] of t.matchAll(/(?:{{ info }}|information_id=)(\d+)/g)) {
      links += 1;
      assert.ok(ids.has(Number(id)), `${name}: страницы information_id=${id} нет в pages.mjs`);
    }
  }
  assert.ok(links >= 40, `ссылок на страницы: ${links}`);
  for (const name of ['information/information', 'information/contact', 'information/np_lead_result']) {
    const t = noComments(twig(name));
    assert.ok(t.startsWith('{{ header }}') && t.trim().endsWith('{{ footer }}'), name);
  }
  assert.match(twig('information/information'), /{{ description }}/);
});

test('бренд: «Накетано» в теме, SQL и страницах не осталось', () => {
  const files = [...allTwig().map((f) => join(THEME, 'template', f)), join(THEME, 'stylesheet/potolki.css'), join(THEME, 'javascript/potolki.js'),
    join(ROOT, 'site/production/sql/potolki-frame.sql'), join(ROOT, 'site/production/sql/potolki-pages.sql')];
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /накетано|naketano/i, f);
});

test('шаблоны twig: блоки if/for закрыты, ссылки наружу — только мессенджеры', () => {
  for (const f of allTwig()) {
    const t = noComments(readFileSync(join(THEME, 'template', f), 'utf8'));
    for (const [open, close] of [['if', 'endif'], ['for', 'endfor']]) {
      const o = (t.match(new RegExp(`{%-?\\s*${open}\\s`, 'g')) || []).length;
      const c = (t.match(new RegExp(`{%-?\\s*${close}\\s*-?%}`, 'g')) || []).length;
      assert.equal(o, c, `${f}: ${open} ${o} ≠ ${close} ${c}`);
    }
    if (f.startsWith('np/')) continue;
    for (const [, url] of t.matchAll(/href="(https?:\/\/[^"]+)"/g)) {
      assert.match(url, /^https:\/\/(t\.me|wa\.me)\//, `${f}: внешняя ссылка ${url}`);
    }
    // WCAG 2.5.3 (Lighthouse label-content-name-mismatch): aria-label содержит видимый текст ссылки,
    // иначе голосовое управление («нажми TG») не находит кнопку.
    for (const [a, label, inner] of t.matchAll(/<a\b[^>]*\baria-label="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const visible = inner.replace(/<svg[\s\S]*?<\/svg>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (visible && !/{{|{%/.test(visible)) assert.ok(label.toLowerCase().includes(visible.toLowerCase()), `${f}: «${label}» не содержит «${visible}» — ${a.slice(0, 80)}`);
    }
  }
});

test('стили и картинки темы: без внешних хостов, иконки и og:image на месте', () => {
  const css = read('site/staging/theme/potolki/stylesheet/potolki.css');
  assert.doesNotMatch(css, /@import|url\(\s*["']?(https?:)?\/\//i);
  for (const f of ['favicon.svg', 'favicon-120.png', 'apple-touch-icon.png', 'og-image.png']) {
    assert.ok(statSync(join(THEME, 'image', f)).size > 0, f);
    assert.ok(twig('header').includes(`catalog/view/theme/potolki/image/${f}`), `${f} подключён в шапке`);
  }
});

// Комментарий заказчика 02.12.2026: «на страницах сайта добавить изображения ... как прототип ... нужны
// реалистичные фото». Регрессия: главная и страницы были без единой фотографии.
const PHOTO_DIR = join(THEME, 'image/photo');
const PHOTOS = JSON.parse(readFileSync(join(PHOTO_DIR, 'photos.json'), 'utf8'));
const webpSize = (file) => {
  // RIFF/WEBP: VP8 (lossy) — размер в кадре, VP8X — в расширенном заголовке.
  const b = readFileSync(file);
  assert.equal(b.toString('ascii', 0, 4), 'RIFF', file);
  assert.equal(b.toString('ascii', 8, 12), 'WEBP', file);
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  return [1 + (b.readUInt32LE(21) & 0x3fff), 1 + ((b.readUInt32LE(21) >> 14) & 0x3fff)];
};

test('первый экран главной использует тексты и порядок выбранного макета этапа 3', () => {
  const home = noComments(twig('home'));
  const start = home.indexOf('<section class="np-hero">');
  const hero = home.slice(start, home.indexOf('</section>', start));
  assert.match(hero, /<h1>Натяжные потолки в Москве<\/h1>\s*<p class="np-hero__tagline">Натянем так, что жена будет довольна\.<\/p>/);
  assert.match(hero, /<p class="np-lead">Под ключ за 1 день: своя бригада без субподряда, плёнка MSD, бесплатный замер с образцами, цена фиксируется в договоре\.<\/p>\s*<p class="np-price">от 319 ₽\/м²<\/p>/);
  assert.match(hero, /при площади от 100 м²\. Монтаж и профиль — отдельно, см\. калькулятор\. Минимальный заказ \(выезд мастера или бригады\) — 15 000 ₽\.<\/p>\s*<ul class="np-ticks">/);
});

test('фото: главная как прототип — фото на первом экране, в карточках видов и помещений, в блоках замера, света и 3D', () => {
  const t = noComments(twig('home'));
  const hero = t.slice(t.indexOf('<section class="np-hero">'), t.indexOf('</section>', t.indexOf('<section class="np-hero">')));
  const heroImg = hero.match(/<figure class="np-hero__photo">\s*<img ([^>]+)>/);
  assert.ok(heroImg, 'на первом экране — отдельное отзывчивое фото под текстом');
  assert.match(heroImg[1], /sizes="100vw"/, 'фото на всю ширину');
  assert.match(heroImg[1], /fetchpriority="high"/, 'фото первого экрана — LCP: без lazy, с приоритетом');
  assert.doesNotMatch(heroImg[1], /loading="lazy"/);
  assert.match(heroImg[1], /width="\d+" height="\d+"/, 'размеры заданы — без сдвига вёрстки (CLS)');
  assert.match(heroImg[1], /alt="[^"]{10,}"/);
  // Форма первого экрана переехала в блок «Бесплатный замер» сразу после полосы фактов.
  assert.ok(t.indexOf('id="zamer"') > t.indexOf('class="np-strip"') && t.indexOf('id="zamer"') < t.indexOf('id="types"'));
  assert.match(t.slice(t.indexOf('id="zamer"'), t.indexOf('id="types"')), /uid: 'hero', form_id: 'zamer'/);
  assert.equal((t.match(/class="np-card np-lift[^"]*"[^>]*><img class="np-card__img"/g) || []).length, 9, 'фото во всех 9 карточках видов');
  assert.equal((t.match(/class="np-room np-lift"[^>]*><img class="np-room__img"/g) || []).length, 6, 'фото во всех 6 карточках помещений');
  for (const id of ['zamer', 'lighting', 'demo3d']) {
    const from = t.indexOf(`id="${id}"`);
    assert.match(t.slice(from, t.indexOf('</section>', from)), /<img [^>]*src="{{ ph }}[a-z]+-\d+\.webp"/, `фото в блоке #${id}`);
  }
  // Ниже первого экрана — только ленивая загрузка, у каждой картинки — размеры и alt.
  const imgs = [...t.matchAll(/<img ([^>]+)>/g)].map((m) => m[1]);
  assert.ok(imgs.length >= 19, `картинок на главной: ${imgs.length}`);
  for (const a of imgs.slice(1)) {
    assert.match(a, /loading="lazy"/, a);
    assert.match(a, /width="\d+" height="\d+"/, a);
    assert.match(a, /alt="[^"]*"/, a);
  }
});

test('фото: все файлы на месте, свои (без внешних хостов), WebP нужного размера, у каждого — автор и лицензия', () => {
  const ids = new Set(PHOTOS.map((p) => p.id));
  let refs = 0;
  for (const name of allTwig()) {
    const t = noComments(readFileSync(join(THEME, 'template', name), 'utf8'));
    assert.doesNotMatch(t, /<img [^>]*src="https?:/, `${name}: картинка со стороннего хоста`);
    for (const [, file] of t.matchAll(/{{ ph }}([a-z0-9-]+\.webp)/g)) {
      refs += 1;
      assert.ok(statSync(join(PHOTO_DIR, file)).size > 0, `${name}: нет image/photo/${file}`);
    }
  }
  assert.ok(refs >= 40, `ссылок на фото: ${refs}`);
  for (const p of PHOTOS) {
    assert.match(p.license, /^(CC0 1\.0|CC BY 2\.0|CC BY-SA [34]\.0|Общественное достояние)$/, `${p.id}: лицензия ${p.license}`);
    assert.match(p.source, /^https:\/\/(commons\.wikimedia\.org|www\.rawpixel\.com|www\.flickr\.com)\//, `${p.id}: источник`);
    assert.ok(p.author && p.title && p.use, p.id);
    for (const [suffix, w, h] of [['400', 400, 300], ['720', 720, 540]]) {
      assert.deepEqual(webpSize(join(PHOTO_DIR, `${p.id}-${suffix}.webp`)), [w, h], `${p.id}-${suffix}.webp — 4:3`);
    }
    const [w, h] = webpSize(join(PHOTO_DIR, `${p.id}-wide.webp`));
    assert.ok(Math.abs(w / h - 8 / 3) < 0.02, `${p.id}-wide.webp — 8:3, а не ${w}×${h}`);
  }
  assert.deepEqual(webpSize(join(PHOTO_DIR, 'hero-900.webp')), [900, 675]);
  assert.deepEqual(webpSize(join(PHOTO_DIR, 'hero-600.webp')), [600, 450]);
  // Каждое фото из image/photo описано в photos.json (новое фото без автора и лицензии не проскочит).
  for (const f of readdirSync(PHOTO_DIR).filter((x) => x.endsWith('.webp') && !x.startsWith('hero-'))) {
    assert.ok(ids.has(f.replace(/-(400|720|wide)\.webp$/, '')), `${f}: нет в photos.json`);
  }
  // Страница источников: все фото, авторы, лицензии, ссылка из подвала; не в индексе.
  const credits = readFileSync(join(PHOTO_DIR, 'credits.html'), 'utf8');
  assert.match(credits, /<meta name="robots" content="noindex, follow">/);
  for (const p of PHOTOS) {
    assert.ok(credits.includes(`href="${p.source.replace(/&/g, '&amp;')}"`), `credits.html: ${p.id}`);
    assert.ok(credits.includes(p.license), `credits.html: лицензия ${p.id}`);
  }
  assert.match(credits, /Авторы и лицензии фотографий/);
  // Ссылка на авторов — обязательна по CC BY и CC BY-SA части фото.
  const footer = noComments(twig('footer'));
  assert.match(footer, /href="catalog\/view\/theme\/potolki\/image\/photo\/credits\.html">Источники фото</);
});

test('фото без подписи «иллюстрации из фотобанков, не наши объекты» (замечание заказчика 03.12.2026, п. 3)', () => {
  // Подписи нет ни в подвале, ни на странице авторов, ни на 3D-странице, ни в генераторе credits.html.
  const pages = {
    footer: noComments(twig('footer')),
    credits: readFileSync(join(PHOTO_DIR, 'credits.html'), 'utf8'),
    'ceiling-3d': read('examples/ceiling-3d/index.html'),
    build_photos: read('experiments/build_photos.py').replace(/^"""[\s\S]*?"""/, ''),
  };
  for (const [name, text] of Object.entries(pages)) {
    assert.doesNotMatch(text, /иллюстрации из открытых фотобанков|не наши объекты|не объекты нашей бригады/, name);
  }
  assert.match(pages['ceiling-3d'], /<a href="\/catalog\/view\/theme\/potolki\/image\/photo\/credits\.html">авторы и лицензии<\/a>/);
});

test('фото: обложки страниц «Информации» — по H1 из pages.mjs, у документов обложки нет', () => {
  const t = noComments(twig('information/information'));
  const covers = Object.fromEntries([...t.slice(t.indexOf('{% set covers'), t.indexOf('{% set alts')).matchAll(/'([^']+)': '([a-z]+)'/g)].map((m) => [m[1], m[2]]));
  const alts = Object.fromEntries([...t.slice(t.indexOf('{% set alts'), t.indexOf('{% set cover ')).matchAll(/'([a-z]+)': '([^']+)'/g)].map((m) => [m[1], m[2]]));
  const byH1 = new Map(PAGES.map((p) => [p.h1, p]));
  for (const [h1, id] of Object.entries(covers)) {
    assert.ok(byH1.has(h1), `обложка для «${h1}»: такого H1 нет в pages.mjs`);
    assert.notEqual(byH1.get(h1).group, 'dokumenty', `${h1}: у документов обложки нет`);
    assert.ok(alts[id], `${id}: нет alt`);
    for (const f of [`${id}-wide.webp`, `${id}-720.webp`]) assert.ok(statSync(join(PHOTO_DIR, f)).size > 0, f);
  }
  for (const p of PAGES.filter((x) => ['vidy', 'pomeshcheniya'].includes(x.group))) assert.ok(covers[p.h1], `нет обложки: ${p.h1}`);
  assert.ok(Object.keys(covers).length >= 23, `обложек: ${Object.keys(covers).length}`);
  assert.match(t, /<img src="{{ ph }}{{ cover }}-wide\.webp" width="1200" height="450" alt="{{ alts\[cover\] }}" fetchpriority="high"/);
});

test('логотип и шапка: знак как на заглушке со световой линией, сетка без ячеек clearfix (замечания 02.12 и 03.12.2026)', () => {
  const h = twig('header');
  const css = read('site/staging/theme/potolki/stylesheet/potolki.css');
  // 03.12.2026, п. 15: «логотип на заглушке был красивее … сделай его таким же везде». Знак — те же фигуры,
  // что в site/stub/private/templates/logo-mark.php (средняя янтарная линия — световая), сплошные цвета:
  // градиент по линии нулевой высоты в objectBoundingBox не рисуется (так линия пропала 02.12.2026).
  const symbol = h.slice(h.indexOf('<symbol id="np-logo"'), h.indexOf('</symbol>', h.indexOf('<symbol id="np-logo"')));
  const shapes = (svg) => (svg.match(/<(rect|path) [^>]*\/>/g) || []).map((x) => x.replace(/ class="[^"]*"/, ''));
  const stubMark = read('site/stub/private/templates/logo-mark.php');
  assert.equal(shapes(symbol).length, 4);
  assert.deepEqual(shapes(symbol), shapes(stubMark), 'знак темы = знак заглушки');
  assert.match(symbol, /<path d="M11 20h18" stroke="#FFC76A"/, 'световая линия в знаке');
  assert.doesNotMatch(symbol, /url\(#|<filter|Gradient/, 'без градиентов и фильтров');
  assert.match(h, /<a class="np-logo"[^>]*><svg class="np-logo__mark" width="40" height="40"[^>]*><use href="#np-logo"\/><\/svg><span class="np-logo__text"><b>Натяжные потолки<\/b> <small>Natyazhnyye-potolki\.ru<\/small>/);
  assert.match(twig('footer'), /<a class="np-footer__logo"[^>]*><svg class="np-logo__mark" width="40" height="40"[^>]*><use href="#np-logo"\/><\/svg><span class="np-footer__logo-text"><b>Натяжные потолки<\/b> <span>Natyazhnyye-potolki\.ru<\/span>/);
  // Начертание — как .logo__name / .logo__domain заглушки: 16 px / 800 и 12 px #A9B0BB, знак без ореола.
  const rule = (sel) => (css.match(new RegExp(`^${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`, 'm')) || [])[1] || '';
  for (const sel of ['.np-logo__text b', '.np-footer__logo b']) assert.match(rule(sel), /font-size: 16px; font-weight: 800/, sel);
  for (const sel of ['.np-logo__text small', '.np-footer__logo-text > span']) assert.match(rule(sel), /font-size: 12px; color: #A9B0BB/, sel);
  assert.equal(rule('.np-logo__mark').trim(), 'flex: none;', 'знак без тени и поворота');
  const stubCss = read('site/stub/public_html/assets/css/site.css');
  assert.match(stubCss, /\.logo__domain \{ font-size: \.75rem; color: var\(--muted-dark\); \}/);
  assert.match(stubCss, /--muted-dark: #A9B0BB;/);
  assert.match(css, /\.np-header::after \{[^}]*var\(--led\)/, 'световая линия под шапкой');
  // Bootstrap 3: .container::before/::after (clearfix) становились ячейками grid/flex — текст первого
  // экрана уезжал во вторую колонку, форма — на следующую строку.
  assert.match(css, /\.container\[class\*="np-"\]::before, \.container\[class\*="np-"\]::after \{ content: none; display: none; \}/);
  // 1200–1299 px: телефон в шапке выталкивал кнопку за край.
  assert.match(css, /@media \(max-width: 1299px\) \{\s*\.np-phone \{ display: none; \}/);
});

test('десктоп как на заглушке (замечание заказчика 03.12.2026): меню в одну строку, яркая световая линия, блоки не наезжают на неё', () => {
  const css = read('site/staging/theme/potolki/stylesheet/potolki.css');
  const rule = (sel) => {
    const m = css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`));
    assert.ok(m, `нет правила ${sel}`);
    return m[1];
  };
  // 1. Меню — одной строкой: пункты не переносятся, на 992–1199 px шапка ужата и не вылезает за край
  //    (было: переполнение 62 px на 992 и 8 px на 1100, experiments/nav_one_line.mjs).
  assert.match(rule('.np-nav__link'), /white-space: nowrap/);
  const mid = css.match(/@media \(min-width: 992px\) and \(max-width: 1199px\) \{([\s\S]*?)\n\}/);
  assert.ok(mid, 'отдельные размеры шапки для 992–1199 px');
  assert.match(mid[1], /\.np-nav__link \{[^}]*padding: 8px 7px;[^}]*font-size: 14px/);
  assert.match(mid[1], /\.np-bar__actions \.np-btn \{/);
  // Световая линия под шапкой и под первым экраном — как .hero__light заглушки: 3 px, тёплый центр
  // #FFE7BD и двойное свечение; под шапкой — конус света.
  const stub = read('site/stub/public_html/assets/css/site.css');
  assert.match(stub, /#FFE7BD/, 'цвет центра линии — из заглушки');
  for (const sel of ['.np-header::after', '.np-hero::after']) {
    const r = rule(sel);
    assert.match(r, /height: 3px/, `${sel}: 3 px`);
    assert.match(r, /linear-gradient\(90deg, transparent 0%, var\(--led\) 20%, #FFE7BD 50%, var\(--led\) 80%, transparent 100%\)/, `${sel}: градиент заглушки`);
    assert.match(r, /box-shadow: 0 0 18px 2px rgba\(255, 199, 106, \.75\)/, `${sel}: яркое свечение`);
  }
  assert.match(rule('.np-header::before'), /radial-gradient\(60% 100% at 50% 0%/);
  // 3. Карточки «12 лет / 3 года / 15 000 ₽» — под линией, а не поверх неё (было margin-top: -28px).
  const strip = rule('.np-strip');
  const mt = Number(strip.match(/margin-top: (-?\d+)px/)?.[1]);
  assert.ok(mt >= 0, `.np-strip margin-top ${mt} px — карточки не наезжают на линию`);
  // 4–10. Колонки «текст + фото/форма» выровнены по верху; фото замера — на высоту колонки.
  assert.match(rule('.np-split'), /align-items: start/);
  assert.match(css, /@media \(min-width: 992px\) \{\s*\.np-sec--zamer \.np-split \{ align-items: stretch; \}/);
  // «Свет и дополнительные работы», «3D-примерочная» (замечание 03.12.2026, 09:56, п. 1–2): фото того же
  // размера, что соседний блок, — пара np-split--pair: колонки тянутся, фото лежит абсолютно и обрезается.
  const t = noComments(twig('home'));
  const sec = (id) => { const from = t.indexOf(`id="${id}"`); return t.slice(from, t.indexOf('</section>', from)); };
  assert.match(sec('lighting'), /<div class="np-split np-split--pair">\s*<figure class="np-photo np-photo--fill">\s*<img [^>]+>\s*<\/figure>\s*<table class="np-table/,
    'свет: фото и таблица цен — одна пара, без текста между ними');
  assert.match(sec('lighting'), /<caption class="sr-only">/, 'подпись таблицы — для читалок: верх таблицы на одной линии с фото');
  assert.match(sec('demo3d'), /<div class="container np-split np-split--pair">\s*<div>[\s\S]*<\/div>\s*<a class="np-demo-shot"/);
  const pair = css.match(/@media \(min-width: 992px\) \{\n  \.np-split\.np-split--pair \{ align-items: stretch; \}([\s\S]*?)\n\}/);
  assert.ok(pair, '.np-split.np-split--pair — выше по специфичности, чем .np-split { align-items: start }');
  assert.match(pair[1], /\.np-split--pair > \.np-photo--fill img, \.np-split--pair > \.np-demo-shot img \{ position: absolute; inset: 0; width: 100%; height: 100%; aspect-ratio: auto; \}/);
  assert.match(pair[1], /\.np-split--pair > \.np-table \{ align-self: start; \}/, 'высоту пары задаёт таблица');
  // 11. Подвал: «Натяжные потолки Natyazhnyye-potolki.ru» — с пробелом (при копировании и для читалок).
  assert.match(twig('footer'), /<b>Натяжные потолки<\/b> <span>Natyazhnyye-potolki\.ru<\/span>/);
  for (const name of ['header', 'footer', 'home']) {
    assert.doesNotMatch(twig(name), /<\/b><(span|small)|<\/span><small/, `${name}: слова в соседних тегах не слипаются`);
  }
});

test('фавикон (замечание 14): одна иконка на всех страницах — тема, прототипы, CRM, 3D, /favicon.ico', () => {
  const icons = ['favicon.svg', 'favicon-120.png', 'apple-touch-icon.png', 'favicon.ico'];
  for (const f of icons) statSync(join(THEME, 'image', f));
  assert.ok(readFileSync(join(THEME, 'image/favicon.ico')).equals(readFileSync(join(ROOT, 'site/stub/public_html/favicon.ico'))), 'favicon.ico — как на заглушке');
  assert.equal(read('site/stub/public_html/favicon.svg'), read('site/staging/theme/potolki/image/favicon.svg'), 'favicon.svg — как на заглушке');
  assert.match(read('site/production/server/theme-remote.sh'), /cp "\$ICO" favicon\.ico/, '/favicon.ico в корне ставит theme.sh');
  const pages = [
    ...readdirSync(join(ROOT, 'site/prototypes'), { recursive: true }).filter((f) => f.endsWith('.html') && !f.startsWith('tests')).map((f) => `site/prototypes/${f}`),
    'examples/ceiling-3d/index.html',
  ];
  assert.ok(pages.length >= 18, `страниц: ${pages.length}`);
  for (const p of pages) {
    const h = read(p);
    assert.match(h, /<link rel="icon" href="\/catalog\/view\/theme\/potolki\/image\/favicon\.svg" type="image\/svg\+xml">/, `${p}: favicon.svg темы`);
    assert.match(h, /<link rel="icon" href="\/catalog\/view\/theme\/potolki\/image\/favicon-120\.png" type="image\/png" sizes="120x120">/, `${p}: png 120`);
    assert.match(h, /<link rel="apple-touch-icon" href="\/catalog\/view\/theme\/potolki\/image\/apple-touch-icon\.png">/, `${p}: apple-touch-icon`);
  }
});

test('potolki-frame.sql: данные магазина — как на заглушке и в ТЗ 2.4; демо-модули сняты только с главной', () => {
  assert.equal(settingValue('config_telephone'), PHONE_SHOWN);
  assert.equal(settingValue('config_address'), cfg('address'));
  assert.equal(settingValue('config_open'), cfg('hours'));
  assert.match(settingValue('config_name'), /^Натяжные потолки/);
  // Title и description главной — строка «Главная» таблицы метатегов ТЗ 2.4.
  const row = read('docs/TZ.md').split('\n').find((l) => l.startsWith('| Главная | `Натяжные потолки в Москве от'));
  assert.ok(row && row.includes(`\`${settingValue('config_meta_title')}\``), 'title главной — из ТЗ 2.4');
  assert.match(settingValue('config_meta_description'), /^Натяжные потолки в Москве под ключ: бесплатный замер, цена в договоре, гарантия\./);
  // Витрина только на русском: английский язык выключен, иначе ocStore отдаёт его по Accept-Language.
  assert.match(FRAME_SQL, /UPDATE `oc_language` SET `status` = 0 WHERE `code` = 'en-gb';/);
  assert.doesNotMatch(FRAME_SQL, /`code` = 'ru-ru'/, 'русский не трогаем');
  // Только UPDATE настроек, выключение en-gb и DELETE из макета «Главная»; e-mail (config_email) не трогаем.
  const statements = FRAME_SQL.replace(/^--.*$/gm, '').split(';').map((s) => s.trim()).filter(Boolean);
  for (const s of statements) {
    assert.match(s, /^(SET NAMES utf8mb4|UPDATE `oc_setting` SET|DELETE FROM `oc_layout_module`\s+WHERE `layout_id` = 1 AND|UPDATE `oc_language` SET `status` = 0 WHERE `code` = 'en-gb'$)/, s);
  }
  assert.doesNotMatch(FRAME_SQL.replace(/^--.*$/gm, ''), /config_email|DROP|TRUNCATE/);
  // Префикс меняет sql.sh одной заменой: oc_ — только внутри обратных кавычек.
  assert.equal(FRAME_SQL.replace(/^--.*$/gm, '').replace(/`oc_[a-z_]+`/g, '').includes('oc_'), false);
});
