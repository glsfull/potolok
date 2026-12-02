// «Каркас» боевой витрины на default + naketano (задача #9, этап 2, решение заказчика 02.12.2026:
// «действовать без покупки» Unishop2). Шапка, подвал и главная темы naketano и SQL с данными магазина
// (site/production/sql/naketano-frame.sql) должны говорить то же, что опубликованная заглушка:
// телефон, мессенджеры, адрес и часы — из site/stub/private/settings.php, цены «от» — из ТЗ 2.8.
// Регрессия: до каркаса боевой домен показывал демо-магазин ocStore — логотип ocStore, телефон
// 123456789, «Адрес», слайд-шоу и витрину ноутбуков на главной.
// Запуск: node --test site/production/tests/naketano-frame.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const THEME = join(ROOT, 'site/staging/theme/naketano');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const twig = (name) => read(`site/staging/theme/naketano/template/common/${name}.twig`);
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
const FRAME_SQL = read('site/production/sql/naketano-frame.sql');
const settingValue = (key) => {
  const m = FRAME_SQL.match(new RegExp(`UPDATE \`oc_setting\` SET \`value\` = '([^']*)'\\s+WHERE \`store_id\` = 0 AND \`code\` = 'config' AND \`key\` = '${key}';`));
  return m && m[1];
};

test('шапка: логотип НАКЕТАНО, телефон из настроек магазина, мессенджеры заглушки, без корзины и кабинета демо-магазина', () => {
  const h = noComments(twig('header'));
  const body = h.slice(h.indexOf('<body>'));
  assert.match(body, /НАКЕТАНО/);
  assert.match(body, /href="tel:{{ telephone\|replace\(/, 'телефон — из config_telephone, ссылка tel: без пробелов и скобок');
  assert.ok(body.includes(`href="${cfg('telegram')}"`) && body.includes(`href="${cfg('whatsapp')}"`));
  assert.match(body, /Люблинская, 141/);
  assert.match(body, /Пн–Пт 9:00–18:00/);
  assert.match(body, /href="{{ contact }}"/);
  for (const demo of ['{{ cart }}', '{{ search }}', '{{ currency }}', '{{ language }}', '{{ menu }}', '{{ wishlist }}', '{{ checkout }}', '{{ logo }}']) {
    assert.ok(!body.includes(demo), `в шапке осталось ${demo}`);
  }
  // В <head> — по-прежнему всё, что нужно модулям ocStore.
  for (const keep of ['{% for style in styles %}', '{% for script in scripts %}', '{% for analytic in analytics %}', 'naketano.css', 'common.js']) {
    assert.ok(h.includes(keep), `в <head> пропало ${keep}`);
  }
  assert.match(h, /{% if link\.rel != 'icon' %}/, 'иконка демо-магазина (config_icon) не выводится');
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
  assert.match(f, /{% for information in informations %}/, 'страницы «Информации» из админки');
  for (const demo of ['{{ voucher }}', '{{ affiliate }}', '{{ return }}', '{{ manufacturer }}', '{{ powered }}']) assert.ok(!f.includes(demo), `в подвале осталось ${demo}`);
  assert.ok(f.includes('{% for script in scripts %}') && f.includes('{% for style in styles %}'));
  // Lighthouse heading-order: после H3 главной заголовки подвала — H2, а не H5 из default.
  assert.doesNotMatch(f, /<h[3-6][\s>]/, 'заголовки подвала — H2');
});

test('главная: модули макета, блоки прототипа, цены «от» из ТЗ 2.8, без выдуманных отзывов, акций и форм', () => {
  const t = noComments(twig('home'));
  assert.ok(t.startsWith('{{ header }}') && t.trim().endsWith('{{ footer }}'));
  assert.ok(t.includes('{{ content_top }}') && t.includes('{{ content_bottom }}'), 'модули макета «Главная» выводятся');
  assert.match(t, /<h1>Натяжные потолки в Москве<\/h1>/);
  assert.equal((t.match(/<h1[\s>]/g) || []).length, 1, 'ровно один H1');
  for (const id of ['types', 'rooms', 'process', 'facts', 'about', 'faq', 'contacts']) assert.match(t, new RegExp(`id="${id}"`), `блок #${id}`);
  // Цены — те же, что в таблице np_calc_price ТЗ (ступень «от 100 м²») и в калькуляторе.
  const tz = read('docs/TZ.md');
  const tzPrice = (code) => {
    const m = tz.match(new RegExp(`\\| \`${code.replace('.', '\\.')}\` \\|[^|]*\\| (\\d[\\d ]*)`));
    assert.ok(m, `в ТЗ нет ${code}`);
    return m[1].trim();
  };
  for (const [name, code] of [['Матовые', 'canvas.matte'], ['Сатиновые', 'canvas.satin'], ['Глянцевые', 'canvas.glossy'], ['Тканевые Descor', 'canvas.descor']]) {
    assert.ok(t.includes(`<b>${name}</b><span>от ${tzPrice(code)} ₽/м²</span>`), `${name}: от ${tzPrice(code)} ₽/м²`);
  }
  for (const [name, price] of [['Теневой профиль', '900'], ['Парящие, профиль с LED', '1 600'], ['Световые линии', '2 500']]) {
    assert.ok(t.includes(`<b>${name}</b><span>${price} ₽/пог. м</span>`), name);
    assert.ok(tz.includes(`${price} ₽/пог. м`), `${price} ₽/пог. м есть в ТЗ`);
  }
  assert.ok(t.includes(`от ${cfg('price_from')} ₽/м²`), 'цена первого экрана — как на заглушке');
  assert.doesNotMatch(t, /<form\b/i, 'формы — этап 4 (модуль заявок np_lead)');
  assert.doesNotMatch(t, /★|Отзывы|Акция|в подарок|рассрочк/i, 'отзывы, акции и рассрочка — только реальные, после согласования');
});

test('шаблоны twig: блоки if/for закрыты, ссылки наружу — только мессенджеры', () => {
  for (const f of readdirSync(join(THEME, 'template'), { recursive: true }).filter((x) => x.endsWith('.twig'))) {
    const t = noComments(readFileSync(join(THEME, 'template', f), 'utf8'));
    for (const [open, close] of [['if', 'endif'], ['for', 'endfor']]) {
      const o = (t.match(new RegExp(`{%-?\\s*${open}\\s`, 'g')) || []).length;
      const c = (t.match(new RegExp(`{%-?\\s*${close}\\s*-?%}`, 'g')) || []).length;
      assert.equal(o, c, `${f}: ${open} ${o} ≠ ${close} ${c}`);
    }
    if (!f.startsWith('common/')) continue;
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
  const css = read('site/staging/theme/naketano/stylesheet/naketano.css');
  assert.doesNotMatch(css, /@import|url\(\s*["']?(https?:)?\/\//i);
  for (const f of ['favicon.svg', 'favicon-120.png', 'apple-touch-icon.png', 'og-image.png']) {
    assert.ok(statSync(join(THEME, 'image', f)).size > 0, f);
    assert.ok(twig('header').includes(`catalog/view/theme/naketano/image/${f}`), `${f} подключён в шапке`);
  }
});

test('naketano-frame.sql: данные магазина — как на заглушке и в ТЗ 2.4; демо-модули сняты только с главной', () => {
  assert.equal(settingValue('config_telephone'), PHONE_SHOWN);
  assert.equal(settingValue('config_address'), cfg('address'));
  assert.equal(settingValue('config_open'), cfg('hours'));
  assert.match(settingValue('config_name'), /НАКЕТАНО/);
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
