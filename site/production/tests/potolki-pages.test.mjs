// Страницы боевого сайта natyazhnyye-potolki.ru — «Информация» ocStore (задача #9).
// Заказчик: «Мы ведь должны были собирать многостраничный сайт, или сейчас это просто заглушка?»
// Тексты — site/production/pages/pages.mjs, SQL — site/production/sql/potolki-pages.sql (собирает
// build-sql.mjs). Тест держит тексты в рамках фактов: цены «от» — из прайса калькулятора, контакты —
// из заглушки, без чужих хостов, e-mail, старого названия и выдуманных цифр.
// Запуск: node --test site/production/tests/potolki-pages.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES, GROUPS, pageHref } from '../pages/pages.mjs';
import { buildSql, htmlEscape, sqlString } from '../pages/build-sql.mjs';
import { DEFAULT_PRICING } from '../../../examples/calculator/calculator.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SQL = readFileSync(join(ROOT, 'site/production/sql/potolki-pages.sql'), 'utf8');
const byId = new Map(PAGES.map((p) => [p.id, p]));
const C = DEFAULT_PRICING.canvas;
const NB = ' ';
const rub = (n) => `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, NB)}${NB}₽`;
// Все текстовые поля страницы — то, что увидит посетитель или поисковик.
const allText = (p) => [p.title, p.h1, p.meta_title, p.meta_description, p.html].join('\n');

// Все цены прайса калькулятора: ступени полотен, цены за м, м², штуку и минимальный заказ.
const PRICE_SET = new Set();
(function collect(o) {
  for (const v of Object.values(o)) {
    if (typeof v === 'number') PRICE_SET.add(v);
    else if (Array.isArray(v)) v.forEach((n) => PRICE_SET.add(n));
    else if (v && typeof v === 'object') collect(v);
  }
})(DEFAULT_PRICING);

test('SQL-файл совпадает со сборкой build-sql.mjs (после правки pages.mjs — пересобрать)', () => {
  assert.equal(SQL, buildSql(), 'node site/production/pages/build-sql.mjs');
});

test('SQL: таблицы только с префиксом `oc_` в обратных кавычках, в текстах обратных кавычек нет', () => {
  const ticks = SQL.match(/`[^`]*`/g) || [];
  assert.ok(ticks.length > 0);
  for (const t of ticks) assert.match(t, /^`oc_[a-z_]+`$/, t);
  for (const p of PAGES) assert.ok(!allText(p).includes('`'), `обратная кавычка на странице ${p.id}`);
  assert.match(SQL, /^SET NAMES utf8mb4;$/m);
  // Каждая страница: oc_information (подвал, включена, индексируется), описание ru, магазин 0, SEO-ключ.
  // noindex в ocStore означает «индексировать»: 1 — да, 0 — <meta name="robots" content="noindex">
  // (на боевом сайте config_noindex_status = 1, демо-страница «О нас» стояла с noindex = 0).
  for (const p of PAGES) {
    assert.ok(SQL.includes(`(information_id, bottom, sort_order, status, noindex) VALUES (${p.id}, 1, ${p.sort_order}, 1, 1) ON DUPLICATE KEY UPDATE`), `oc_information ${p.id}: индексируется`);
    assert.ok(SQL.includes(`VALUES (${p.id}, 1, ${sqlString(htmlEscape(p.title))}, `), `описание ${p.id}`);
    assert.ok(SQL.includes(`(information_id, store_id) VALUES (${p.id}, 0);`), `магазин ${p.id}`);
    assert.ok(SQL.includes(`VALUES (0, 1, 'information_id=${p.id}', '${p.slug}');`), `SEO-ключ ${p.id}`);
  }
  assert.match(SQL, /DELETE FROM `oc_seo_url` WHERE query IN \(/);
  assert.match(SQL, /DELETE FROM `oc_information_description` WHERE information_id IN \([^)]+\) AND language_id <> 1;/);
});

test('экранирование: HTML как в админке ocStore, затем строка MySQL', () => {
  assert.equal(htmlEscape('a & <b> "c"'), 'a &amp; &lt;b&gt; &quot;c&quot;');
  assert.equal(sqlString("д'Арк \\ \n"), "'д\\'Арк \\\\ \\n'");
  // В SQL нет сырых тегов и неэкранированных кавычек внутри литералов.
  assert.ok(!/<p>|<h2>|<a /.test(SQL), 'теги должны быть экранированы');
});

test('id уникальны, демо-страницы 3–6 переписаны; группы и порядок', () => {
  const ids = PAGES.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of [3, 4, 5, 6]) assert.ok(byId.has(id), `нет страницы ${id}`);
  assert.deepEqual([...ids].sort((a, b) => a - b), Array.from({ length: 28 }, (_, i) => i + 3));
  for (const p of PAGES) assert.ok(Object.hasOwn(GROUPS, p.group), `группа ${p.group}`);
  assert.deepEqual(PAGES.map((p) => p.sort_order), PAGES.map((_, i) => i + 1));
  assert.equal(pageHref(7), 'index.php?route=information/information&information_id=7');
});

test('slug уникальны и в латинице через дефис', () => {
  const slugs = PAGES.map((p) => p.slug);
  assert.equal(new Set(slugs).size, slugs.length);
  for (const s of slugs) assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/, s);
});

test('поля влезают в колонки ocStore; meta_description — 120–160 символов; h1 только в meta_h1', () => {
  for (const p of PAGES) {
    assert.ok(p.title.length <= 64, `title ${p.id}: ${p.title.length}`);
    assert.ok(p.h1.length <= 255 && p.meta_title.length <= 255, `h1/meta_title ${p.id}`);
    assert.ok(p.meta_description.length >= 120 && p.meta_description.length <= 160,
      `meta_description ${p.id}: ${p.meta_description.length}`);
    assert.ok(!/<h1/i.test(p.html), `h1 в тексте ${p.id}`);
    assert.ok(p.html.length > 0);
  }
});

test('ссылки: на существующие страницы, калькулятор, 3D-демо, форму, телефон и мессенджеры — и только', () => {
  const allowed = [
    /^index\.php\?route=information\/information&amp;information_id=\d+$/,
    /^index\.php\?route=information\/contact$/,
    /^index\.php\?route=common\/home#calc$/,
    /^\/prototip\/3d\/ceiling-3d\/$/,
    /^tel:\+79969771843$/,
    /^https:\/\/t\.me\/\+79969771843$/,
    /^https:\/\/wa\.me\/79969771843$/,
  ];
  for (const p of PAGES) {
    for (const [, href] of p.html.matchAll(/href="([^"]*)"/g)) {
      assert.ok(allowed.some((re) => re.test(href)), `страница ${p.id}: ${href}`);
      const m = href.match(/information_id=(\d+)/);
      if (m) {
        assert.ok(byId.has(Number(m[1])), `страница ${p.id} ссылается на несуществующую ${m[1]}`);
        assert.notEqual(Number(m[1]), p.id, `страница ${p.id} ссылается сама на себя`);
      }
    }
    // Внешние адреса — только мессенджеры заказчика (и в тексте, и в атрибутах).
    for (const [url] of allText(p).matchAll(/https?:\/\/[^\s"'<)]+/g)) {
      assert.ok(['https://t.me/+79969771843', 'https://wa.me/79969771843'].includes(url), `страница ${p.id}: ${url}`);
    }
    assert.ok(!/www\.|\.(com|net|org)\b/i.test(allText(p)), `чужой хост на странице ${p.id}`);
  }
});

test('коммерческие страницы заканчиваются кнопкой «Вызвать замерщика»', () => {
  const CTA = '<p><a class="np-btn np-btn--cta np-lead-open" href="index.php?route=information/contact" data-form="zamer">Вызвать замерщика</a></p>';
  for (const p of PAGES) {
    if (p.group === 'dokumenty') assert.ok(!p.html.includes('np-lead-open'), `кнопка в документе ${p.id}`);
    else assert.ok(p.html.endsWith(CTA), `нет кнопки в конце страницы ${p.id}`);
  }
});

test('нет старого названия, e-mail, 4-байтовых символов (utf8 в старых таблицах)', () => {
  for (const p of PAGES) {
    const t = allText(p);
    assert.ok(!/накетано|naketano/i.test(t), `старое название на странице ${p.id}`);
    assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(t), `e-mail на странице ${p.id}`);
    for (const ch of t) assert.ok(ch.codePointAt(0) <= 0xffff, `4-байтовый символ на странице ${p.id}`);
  }
  for (const ch of SQL) assert.ok(ch.codePointAt(0) <= 0xffff);
});

test('цены: каждая сумма в ₽ есть в прайсе калькулятора, цены «от» полотен — ступень от 100 м²', () => {
  for (const p of PAGES) {
    for (const [, n] of allText(p).matchAll(/(\d{1,3}(?:[\s ]\d{3})*)\s*₽/g)) {
      const v = Number(n.replace(/[\s ]/g, ''));
      assert.ok(PRICE_SET.has(v), `страница ${p.id}: ${n} ₽ нет в DEFAULT_PRICING`);
    }
  }
  const from = (key) => `от ${rub(C[key].tiers[0])}/м²`;
  assert.ok(byId.get(11).html.includes(from('matte')));
  assert.ok(byId.get(12).html.includes(from('satin')));
  assert.ok(byId.get(13).html.includes(from('glossy')));
  assert.ok(byId.get(14).html.includes(from('descor')) && byId.get(14).html.includes(from('clipso')));
  assert.match(byId.get(11).meta_title, new RegExp(`от ${C.matte.tiers[0]} ₽/м²`));
  const prices = byId.get(7).html;
  for (const k of ['matte', 'satin', 'glossy', 'descor']) assert.ok(prices.includes(from(k)), `«Цены»: ${k}`);
  // Минимальный заказ — 15 000 ₽ (прайс калькулятора; таблица ТЗ с 6 000 ₽ устарела).
  for (const id of [7, 28, 30]) {
    assert.ok(byId.get(id).html.includes(rub(DEFAULT_PRICING.minOrder)), `минимальный заказ на странице ${id}`);
  }
  assert.equal(DEFAULT_PRICING.minOrder, 15000);
  // Цена всегда «от»: перед суммой стоит «от» (в таблице ступеней по площади — заголовки «от N м²»).
  for (const p of PAGES) {
    const body = p.html.replace(/<table class="np-table"><thead><tr><th>Полотно, ₽\/м²<\/th>[\s\S]*?<\/table>/, '');
    for (const m of body.matchAll(/(\S+)\s(\d{1,3}(?: \d{3})*) ₽/g)) {
      if (Number(m[2].replace(/ /g, '')) === DEFAULT_PRICING.minOrder) continue;
      assert.match(m[1], /(^|[>(])от$/, `страница ${p.id}: «${m[0]}» без «от»`);
    }
  }
});

test('бренд «Натяжные потолки» — рядом с доменом или адресом шоурума', () => {
  for (const p of PAGES) {
    const t = [p.meta_title, p.meta_description, `${p.h1}\n${p.html}`];
    for (const s of t) {
      for (const m of s.matchAll(/«Натяжные потолки»/g)) {
        const around = s.slice(Math.max(0, m.index - 200), m.index + 200);
        assert.match(around, /natyazhnyye-potolki\.ru|Люблинск/, `страница ${p.id}: бренд без домена или адреса`);
      }
    }
  }
});

test('контакты как на заглушке; гарантия без выдуманного срока', () => {
  const about = byId.get(4).html;
  assert.ok(about.includes('Москва, ул. Люблинская, д. 141 (м. Люблино)'));
  assert.ok(about.includes('Пн–Пт с 9:00 до 18:00, сб и вс — выходные'));
  assert.ok(about.includes('href="tel:+79969771843">+7 (996) 977-18-43</a>'));
  for (const p of PAGES) {
    const t = allText(p);
    assert.ok(!/гаранти\S*\s+(на\s+)?\d+\s*(год|лет)/i.test(t), `срок гарантии на странице ${p.id}`);
    // «Отзыв согласия» в документах — не отзывы клиентов: ищем только «отзывы/отзывов/отзывам».
    assert.ok(!/\d+\s*(лет|года)\s+на\s+рынке|отзыв(ы|ов|ам|ами)(?!\p{L})|скидк|(?<!\p{L})акци[яи]|рассрочк/iu.test(t), `непроверенный факт на странице ${p.id}`);
  }
  // Документы: версия согласия как в форме заявки (NpLeadForm::CONSENT_VERSION), черновик реквизитов.
  assert.ok(byId.get(5).html.includes('Версия 2026-12-01'));
  for (const id of [3, 5]) assert.ok(byId.get(id).html.includes('Черновик документа'), `черновик ${id}`);
});
