// Проверки серых прототипов CRM np_crm (этап 2, ТЗ 2.6.10).
// Запуск: node --test site/prototypes/tests/crm.test.mjs  (без зависимостей, разбор регулярками)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..', '..');
const CRM = resolve(HERE, '..', 'crm');
const TZ = resolve(ROOT, 'docs', 'TZ.md');
const FORMS = resolve(ROOT, 'docs', 'stage-2', 'formy-i-celi.json');

const SCREENS = [
  { file: 'kanban.html', n: 1 },
  { file: 'sdelka.html', n: 2 },
  { file: 'kalendar.html', n: 3 },
  { file: 'zamershchik.html', n: 4 },
];
const PAGES = ['index.html', ...SCREENS.map((s) => s.file)];

const read = (p) => readFileSync(p, 'utf8');
const html = Object.fromEntries(PAGES.filter((f) => existsSync(resolve(CRM, f))).map((f) => [f, read(resolve(CRM, f))]));

const decode = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&amp;/g, '&');
const text = (s) => decode(s.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const norm = (s) => s.replace(/\s+/g, ' ').trim().toLowerCase();

function attrValues(src, names) {
  const re = new RegExp(`\\s(${names.join('|')})\\s*=\\s*("([^"]*)"|'([^']*)')`, 'gi');
  const out = [];
  for (const m of src.matchAll(re)) out.push({ name: m[1].toLowerCase(), value: decode(m[3] ?? m[4] ?? '') });
  return out;
}

function ids(src) {
  return [...src.matchAll(/\sid\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
}

/** Воронки и этапы из строки «Воронки и сделки» таблицы ТЗ 2.6.10. */
function pipelinesFromTz() {
  const tz = read(TZ);
  const start = tz.indexOf('### 2.6.10.');
  assert.ok(start >= 0, 'В ТЗ нет раздела 2.6.10');
  const end = tz.indexOf('\n### ', start + 10);
  const section = tz.slice(start, end < 0 ? undefined : end);
  const row = section.split('\n').find((l) => /^\|\s*Воронки и сделки\s*\|/.test(l));
  assert.ok(row, 'В ТЗ 2.6.10 нет строки «Воронки и сделки»');
  const pipelines = [];
  for (const m of row.matchAll(/\*\*([^*]+)\*\*\s*\(([^)]*)\)/g)) {
    const [main, ...rest] = m[2].split(';');
    const stages = main.split('→').map((s) => s.trim()).filter(Boolean);
    pipelines.push({ name: m[1].trim(), stages, lost: rest.join(';').trim() });
  }
  return pipelines;
}

test('файлы прототипа CRM на месте', () => {
  for (const f of [...PAGES, 'assets/crm.css']) {
    assert.ok(existsSync(resolve(CRM, f)), `нет файла site/prototypes/crm/${f}`);
  }
});

for (const f of PAGES) {
  test(`${f}: lang, viewport, noindex, один h1, баннер`, () => {
    const s = html[f];
    assert.ok(s, `нет ${f}`);
    assert.match(s, /<html[^>]*\slang=["']ru["']/i, 'нет <html lang="ru">');
    assert.match(s, /<meta[^>]+name=["']viewport["'][^>]+content=["'][^"']*width=device-width/i, 'нет viewport');
    assert.match(s, /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex[^"']*nofollow/i, 'нет noindex, nofollow');
    assert.equal((s.match(/<h1[\s>]/gi) || []).length, 1, 'должен быть ровно один h1');
    assert.match(s, /<title>[^<]{5,}<\/title>/i, 'нет title');
    const scr = SCREENS.find((x) => x.file === f);
    const banner = text((s.match(/<div class="proto-banner">([\s\S]*?)<\/div>/) || [])[1] || '');
    if (scr) assert.ok(banner.includes(`Прототип CRM · экран ${scr.n} из 4 · ТЗ 2.6.10`), `баннер «экран ${scr.n} из 4»: «${banner}»`);
    else assert.ok(banner.includes('Прототип CRM'), 'нет баннера прототипа');
  });

  test(`${f}: боковое меню админки`, () => {
    const s = html[f];
    const nav = (s.match(/<nav class="sidebar-nav"[\s\S]*?<\/nav>/) || [''])[0];
    const items = text(nav);
    for (const name of ['Сделки', 'Календарь', 'Контакты', 'Компании', 'Задачи', 'Бригады', 'Отчёты', 'Настройки']) {
      assert.ok(items.includes(name), `в меню нет пункта «${name}»`);
    }
    assert.match(s, /data-sidebar-toggle/, 'нет кнопки сворачивания меню');
  });

  test(`${f}: id уникальны, aria-controls и якоря ссылаются на существующие id`, () => {
    const s = html[f];
    const list = ids(s);
    const dup = list.filter((x, i) => list.indexOf(x) !== i);
    assert.deepEqual(dup, [], `повторяются id: ${dup.join(', ')}`);
    const set = new Set(list);
    for (const { value } of attrValues(s, ['aria-controls', 'aria-labelledby', 'aria-describedby', 'for'])) {
      for (const id of value.split(/\s+/).filter(Boolean)) assert.ok(set.has(id), `ссылка на несуществующий id «${id}»`);
    }
    for (const { value } of attrValues(s, ['href'])) {
      if (value.startsWith('#') && value.length > 1) assert.ok(set.has(value.slice(1)), `якорь ${value} не найден`);
    }
  });

  test(`${f}: нет внешних http(s)-ресурсов`, () => {
    const s = html[f];
    for (const { name, value } of attrValues(s, ['src', 'href', 'srcset', 'action', 'poster', 'data', 'formaction'])) {
      assert.doesNotMatch(value, /^\s*(https?:)?\/\//i, `внешний ресурс в ${name}="${value}"`);
    }
    assert.doesNotMatch(s, /url\(\s*['"]?(https?:)?\/\//i, 'внешний url() в inline-стилях');
    assert.doesNotMatch(s, /@import/i, '@import запрещён');
  });

  test(`${f}: относительные ссылки ведут на существующие файлы внутри crm/`, () => {
    const s = html[f];
    for (const { value } of attrValues(s, ['href', 'src'])) {
      if (!value || /^(#|tel:|mailto:|javascript:|data:)/i.test(value)) continue;
      const path = value.split('#')[0].split('?')[0];
      const target = resolve(CRM, path);
      if (!target.startsWith(CRM + sep)) continue; // ссылки за пределы crm/ — в отдельном тесте
      assert.ok(existsSync(target), `битая ссылка ${value}`);
      const hash = value.includes('#') ? value.split('#')[1] : '';
      if (hash && target.endsWith('.html')) {
        assert.ok(ids(read(target)).includes(hash), `в ${path} нет якоря #${hash}`);
      }
    }
  });
}

{
  const parentLinks = [];
  for (const [f, s] of Object.entries(html)) {
    for (const { value } of attrValues(s, ['href', 'src'])) {
      if (!value || /^(#|tel:|mailto:|javascript:|data:)/i.test(value)) continue;
      // /catalog/view/theme/potolki/… — файлы темы на сайте (фавикон главной), в репозитории — site/staging/theme/potolki.
      const clean = value.split('#')[0].split('?')[0];
      const target = clean.startsWith('/catalog/view/theme/potolki/')
        ? resolve(ROOT, 'site/staging/theme/potolki', clean.slice('/catalog/view/theme/potolki/'.length))
        : resolve(CRM, clean);
      if (!target.startsWith(CRM + sep)) parentLinks.push({ f, value, target });
    }
  }
  const missing = parentLinks.filter((l) => !existsSync(l.target));
  // Общий индекс прототипов (site/prototypes/index.html) делается отдельно: пока его нет, тест помечен todo.
  test('ссылки из crm/ наружу (общий индекс прототипов) существуют', {
    todo: missing.length ? `ещё нет: ${[...new Set(missing.map((l) => relative(ROOT, l.target)))].join(', ')}` : false,
  }, () => {
    assert.ok(parentLinks.some((l) => l.f === 'index.html' && /(^|\/)\.\.\/index\.html$/.test(l.value)), 'index.html должен ссылаться на ../index.html');
    for (const l of parentLinks) assert.ok(existsSync(l.target), `${l.f}: битая ссылка ${l.value}`);
  });
}

test('index.html ссылается на все 4 экрана', () => {
  const hrefs = attrValues(html['index.html'], ['href']).map((a) => a.value);
  for (const { file } of SCREENS) assert.ok(hrefs.includes(file), `нет ссылки на ${file}`);
  assert.ok(hrefs.includes('../index.html'), 'нет ссылки на общий индекс прототипов ../index.html');
});

test('канбан: все воронки и этапы из ТЗ 2.6.10 — колонками в том же порядке', () => {
  const pipelines = pipelinesFromTz();
  assert.ok(pipelines.length >= 1, 'не удалось разобрать воронки из ТЗ');
  const s = html['kanban.html'];
  const page = norm(text(s));
  const columns = [...s.matchAll(/<section class="kcol[^"]*"[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>/g)]
    .map((m) => norm(text(m[1]).replace(/\s+[\d\s]+$/, '')));
  for (const p of pipelines) {
    assert.ok(page.includes(norm(p.name)), `нет воронки «${p.name}»`);
    for (const st of p.stages) assert.ok(page.includes(norm(st)), `этап «${st}» (${p.name}) не найден в kanban.html`);
    const want = p.stages.map(norm);
    const found = columns.some((_, i) => want.every((w, j) => columns[i + j] === w));
    assert.ok(found, `колонки воронки ${p.name} не идут подряд в порядке ТЗ: ${p.stages.join(' → ')}`);
    if (/провал/i.test(p.lost)) {
      assert.match(s, /class="kcol is-lost"/, `у воронки ${p.name} в ТЗ есть провал с причиной — нужна колонка провала`);
      assert.ok(page.includes('причин'), 'у колонки провала должна быть причина');
    }
  }
});

test('канбан: фильтры, поиск, «+ Сделка», счётчики, прокрутка, заметка о 1 000 сделок', () => {
  const s = html['kanban.html'];
  const t = text(s);
  for (const name of ['responsible_id', 'source', 'period']) assert.match(s, new RegExp(`<select name="${name}"`), `нет фильтра ${name}`);
  assert.match(s, /type="search"/, 'нет поиска');
  assert.ok(t.includes('+ Сделка'), 'нет кнопки «+ Сделка»');
  assert.match(s, /class="kanban-scroll"/, 'нет контейнера горизонтальной прокрутки');
  assert.ok(/1 000/.test(t) && /1,5 с/.test(t), 'нет заметки о производительности (1 000 сделок ≤ 1,5 с)');
  assert.match(s, /badge-overdue/, 'нет метки просроченной задачи');
  assert.match(s, /Замер: \d\d\.\d\d/, 'нет даты замера на карточке');
});

test('бейджи источников используют id форм из formy-i-celi.json', () => {
  const forms = JSON.parse(read(FORMS)).forms;
  const known = new Map(forms.map((f) => [f.id, f.title]));
  const extra = new Set(['call', 'manual']); // входящий звонок (api/np/crm/call) и ручное создание
  for (const f of PAGES) {
    for (const m of html[f].matchAll(/data-form-id="([^"]+)"[^>]*>([^<]*)</g)) {
      const [, id, label] = m;
      assert.ok(known.has(id) || extra.has(id), `${f}: неизвестный form_id «${id}»`);
      if (known.has(id)) assert.equal(label.trim(), known.get(id), `${f}: подпись бейджа ${id}`);
    }
  }
  const kanbanIds = new Set([...html['kanban.html'].matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]));
  for (const id of known.keys()) assert.ok(kanbanIds.has(id), `в фильтре источников нет формы ${id}`);
});

test('карточка сделки: обязательные блоки и кнопки', () => {
  const s = html['sdelka.html'];
  const t = text(s);
  for (const w of ['Позвонить', 'Назначить замер', 'Создать смету', 'yclid', 'utm_source', 'Смета', 'Договор', 'Акт', 'Аванс', 'Остаток', 'Замерщик', 'Бригада', 'Запись']) {
    assert.ok(t.includes(w), `нет «${w}»`);
  }
  for (const tbl of ['oc_np_crm_deal', 'oc_np_crm_contact', 'oc_np_crm_company', 'oc_np_crm_task', 'oc_np_crm_activity', 'oc_np_crm_document', 'oc_np_crm_payment', 'oc_np_crm_crew', 'calc_payload']) {
    assert.ok(t.includes(tbl), `нет подписи источника данных ${tbl}`);
  }
  assert.match(s, /data-dropdown/, 'нет выбора этапа');
});

test('календарь и экран замерщика: ключевые элементы', () => {
  const k = text(html['kalendar.html']);
  for (const w of ['Конфликт', 'Свободное окно', 'Выполнен', 'Перенесён', 'Бригада', 'Петров', 'Перетаск']) assert.ok(k.includes(w), `календарь: нет «${w}»`);
  assert.match(html['kalendar.html'], /class="cal-week/, 'нет недельного вида');
  assert.match(html['kalendar.html'], /class="day-list-wrap"/, 'нет списка по дням для телефона');
  const z = text(html['zamershchik.html']);
  for (const w of ['Площадь', 'Периметр', 'Углы', 'Трубы', 'Светильники', 'Фото', 'Сформировать смету', 'Замер выполнен', 'Офлайн', 'Позвонить', 'Маршрут']) {
    assert.ok(z.includes(w), `замерщик: нет «${w}»`);
  }
  assert.match(html['zamershchik.html'], /type="file"/, 'нет загрузки фото');
});

test('crm.css: только оттенки серого, брейкпоинты 768/1200, системный шрифт', () => {
  const css = read(resolve(CRM, 'assets', 'crm.css'));
  for (const m of css.matchAll(/#([0-9a-f]{3}|[0-9a-f]{6})\b/gi)) {
    const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
    const [r, g, b] = [0, 2, 4].map((i) => h.slice(i, i + 2).toLowerCase());
    assert.ok(r === g && g === b, `цвет не серый: #${m[1]}`);
  }
  for (const m of css.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/gi)) {
    assert.ok(m[1] === m[2] && m[2] === m[3], `цвет не серый: ${m[0]}`);
  }
  assert.doesNotMatch(css, /\b(hsl|oklch|lab)\(/i, 'используйте только серые hex / rgb');
  assert.match(css, /@media \(min-width: 768px\)/);
  assert.match(css, /@media \(min-width: 1200px\)/);
  assert.match(css, /system-ui/);
  assert.doesNotMatch(css, /url\(\s*['"]?(https?:)?\/\//i, 'внешний url() в CSS');
  assert.doesNotMatch(css, /@import|@font-face/i, 'без внешних шрифтов и импорта');
});

test('без реальных персональных данных: телефоны только +7 900 000-00-xx', () => {
  for (const f of PAGES) {
    const t = text(html[f]);
    for (const m of t.matchAll(/\+7[\s(]*\d{3}[)\s]*\d{3}[-\s]?\d{2}[-\s]?\d{2}/g)) {
      assert.match(m[0], /^\+7[\s(]*900[)\s]*000/, `${f}: телефон ${m[0]} не похож на фиктивный`);
    }
    for (const { value } of attrValues(html[f], ['href'])) {
      if (value.startsWith('tel:')) assert.match(value, /^tel:\+7900000\d{4}$/, `${f}: ${value}`);
    }
  }
});
