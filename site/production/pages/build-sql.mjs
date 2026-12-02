#!/usr/bin/env node
// Сборка site/production/sql/potolki-pages.sql из pages.mjs (задача #9).
// Запуск: node site/production/pages/build-sql.mjs — файл пересобирается целиком, побайтно
// одинаково при одинаковом pages.mjs и прайсе калькулятора (тест potolki-pages.test.mjs сверяет).

import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGES } from './pages.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = resolve(HERE, '../sql/potolki-pages.sql');

/** Как админка ocStore: htmlspecialchars (& < > ") — витрина делает html_entity_decode. */
export const htmlEscape = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Строковый литерал MySQL: обратная косая черта, кавычка и перевод строки экранируются. */
export const sqlString = (s) =>
  `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, '\\n')}'`;

const text = (s) => sqlString(htmlEscape(s));

const HEADER = `-- =============================================================================
-- Страницы сайта natyazhnyye-potolki.ru — «Информация» ocStore (задача #9)
-- =============================================================================
-- ФАЙЛ СГЕНЕРИРОВАН: не правьте его руками. Тексты — site/production/pages/pages.mjs,
-- сборка — node site/production/pages/build-sql.mjs; тест potolki-pages.test.mjs
-- проверяет, что файл совпадает со сборкой.
--
-- Что делает: создаёт или переписывает ${PAGES.length} информационных страниц (id ${Math.min(...PAGES.map((p) => p.id))}–${Math.max(...PAGES.map((p) => p.id))}):
-- компания, цены и услуги, виды потолков, помещения, документы (политика ПДн,
-- согласие, cookie). Страницы 3–6 — демо-страницы ocStore, их тексты заменяются.
-- Для каждой: oc_information (в подвале, включена, индексируется), русское описание
-- (заголовок, текст, meta_title, meta_h1, meta_description), магазин 0 и SEO-ключ
-- (oc_seo_url, пригодится, когда включат ЧПУ). Описания на других языках у этих id
-- удаляются (английский отключён каркасом potolki-frame.sql).
--
-- Повторный запуск безопасен: INSERT ... ON DUPLICATE KEY UPDATE, SEO-ключи
-- удаляются и вставляются заново.
--
-- Как применить (с копией базы и сбросом кэша):
--   SSH_CMD='ssh ...' site/production/sql.sh site/production/sql/potolki-pages.sql
-- Префикс oc_ в обратных кавычках sql.sh заменяет на префикс боевой базы.
-- =============================================================================

SET NAMES utf8mb4;
`;

export function buildSql(pages = PAGES) {
  const ids = pages.map((p) => p.id).join(', ');
  const queries = pages.map((p) => sqlString(`information_id=${p.id}`)).join(', ');
  const keywords = pages.map((p) => sqlString(p.slug)).join(', ');
  const out = [HEADER];
  out.push(`-- Русский язык ocStore: language_id = 1 (ru-ru в установке ocStore).`);
  out.push(`DELETE FROM \`oc_information_description\` WHERE information_id IN (${ids}) AND language_id <> 1;`);
  out.push(`DELETE FROM \`oc_seo_url\` WHERE query IN (${queries});`);
  out.push(`DELETE FROM \`oc_seo_url\` WHERE keyword IN (${keywords}) AND query LIKE 'information_id=%';`);
  out.push('');
  for (const p of pages) {
    out.push(`-- ${p.id}: ${p.title} (${p.slug})`);
    // noindex в ocStore — «индексировать»: 1 — да; 0 при config_noindex_status = 1 даёт <meta robots noindex>
    // (catalog/controller/information/information.php: if ($information_info['noindex'] <= 0 && …)).
    out.push(
      `INSERT INTO \`oc_information\` (information_id, bottom, sort_order, status, noindex) VALUES (${p.id}, 1, ${p.sort_order}, 1, 1)` +
        ' ON DUPLICATE KEY UPDATE bottom = VALUES(bottom), sort_order = VALUES(sort_order), status = VALUES(status), noindex = VALUES(noindex);',
    );
    out.push(
      'INSERT INTO `oc_information_description` (information_id, language_id, title, description, meta_title, meta_h1, meta_description, meta_keyword) VALUES ' +
        `(${p.id}, 1, ${text(p.title)}, ${text(p.html)}, ${text(p.meta_title)}, ${text(p.h1)}, ${text(p.meta_description)}, '')` +
        ' ON DUPLICATE KEY UPDATE title = VALUES(title), description = VALUES(description), meta_title = VALUES(meta_title), meta_h1 = VALUES(meta_h1), meta_description = VALUES(meta_description), meta_keyword = VALUES(meta_keyword);',
    );
    out.push(`INSERT IGNORE INTO \`oc_information_to_store\` (information_id, store_id) VALUES (${p.id}, 0);`);
    out.push(`INSERT INTO \`oc_seo_url\` (store_id, language_id, query, keyword) VALUES (0, 1, ${sqlString(`information_id=${p.id}`)}, ${sqlString(p.slug)});`);
    out.push('');
  }
  return out.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT, buildSql());
  console.log(`${OUT}: ${PAGES.length} страниц`);
}
