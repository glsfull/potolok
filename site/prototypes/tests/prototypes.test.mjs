// Проверки серых прототипов 11 шаблонов сайта (этап 2, критерий F2).
// Запуск: node --test site/prototypes/tests/prototypes.test.mjs  (без зависимостей, разбор регулярками)
// Источник истины для форм и целей — docs/stage-2/formy-i-celi.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROTO = resolve(HERE, '..');
const ROOT = resolve(PROTO, '..', '..');
const C = JSON.parse(readFileSync(resolve(ROOT, 'docs', 'stage-2', 'formy-i-celi.json'), 'utf8'));
const FORMS = Object.fromEntries(C.forms.map((f) => [f.id, f]));
const GOAL_IDS = new Set(C.goals.map((g) => g.id));

const read = (f) => readFileSync(resolve(PROTO, f), 'utf8');
const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const attrs = (tag) => {
  const out = {};
  for (const m of tag.matchAll(/\s([\w:-]+)(?:\s*=\s*"([^"]*)")?/g)) out[m[1].toLowerCase()] = m[2] ?? '';
  return out;
};
const formsOf = (src) => [...strip(src).matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)].map((m) => ({ a: attrs(m[1]), body: m[2] }));
const controlsOf = (body) => [...body.matchAll(/<(input|select|textarea)\b([^>]*)>/g)].map((m) => ({ tag: m[1], a: attrs(m[2]) }));
const goalsOf = (src) => new Set([...strip(src).matchAll(/\sdata-goal="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/).filter(Boolean)));

// ---------- Контракт ----------
test('контракт: id целей уникальны', () => {
  const ids = C.goals.map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length);
});
test('контракт: все цели форм и страниц описаны в goals[]', () => {
  for (const f of C.forms) for (const g of f.goals) assert.ok(GOAL_IDS.has(g), `форма ${f.id}: цели ${g} нет в goals[]`);
  for (const p of C.pages) for (const g of p.goals) assert.ok(GOAL_IDS.has(g), `страница ${p.file}: цели ${g} нет в goals[]`);
});
test('контракт: формы страниц описаны в forms[]', () => {
  for (const p of C.pages) for (const f of p.forms) assert.ok(FORMS[f], `${p.file}: формы ${f} нет в forms[]`);
});
test('контракт: 11 шаблонов', () => assert.equal(C.pages.length, 11));

// ---------- Общие файлы и индекс ----------
test('assets: proto.css и proto.js на месте, без внешних ресурсов', () => {
  for (const f of ['assets/proto.css', 'assets/proto.js']) {
    assert.ok(existsSync(resolve(PROTO, f)), f);
    const s = read(f);
    assert.doesNotMatch(s, /url\(\s*['"]?(https?:)?\/\//i, `${f}: внешний url()`);
    assert.doesNotMatch(s, /@import/i, `${f}: @import`);
  }
});
test('index.html: ссылки на все 11 шаблонов и раздел CRM', () => {
  const s = read('index.html');
  for (const p of C.pages) assert.match(s, new RegExp(`href="${p.file}"`), `нет ссылки на ${p.file}`);
  assert.match(s, /href="crm\/index\.html"/);
  assert.match(s, /<html lang="ru"/);
  assert.match(s, /<meta name="robots" content="noindex, nofollow">/);
});

// ---------- Каждый шаблон ----------
for (const page of C.pages) {
  const file = page.file;
  const path = resolve(PROTO, file);
  test(`${file}: файл существует`, () => assert.ok(existsSync(path)));
  if (!existsSync(path)) continue;
  const src = read(file);
  const clean = strip(src);
  const forms = formsOf(src);

  test(`${file}: lang, viewport, robots, title, один h1`, () => {
    assert.match(src, /<html lang="ru"/);
    assert.match(src, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
    assert.match(src, /<meta name="robots" content="noindex, nofollow">/);
    assert.match(src, /<title>[^<]+<\/title>/);
    assert.equal((clean.match(/<h1[\s>]/g) || []).length, 1);
  });

  test(`${file}: шапка, подвал, плавающая кнопка, баннер прототипа`, () => {
    assert.match(clean, /class="proto-banner"[^>]*>Прототип · шаблон \d+ из 11/);
    assert.match(clean, /<a class="logo" href="glavnaya\.html">[\s\S]*?<b>Натяжные потолки<\/b><small>Natyazhnyye-potolki\.ru<\/small>/, 'подпись логотипа — как на заглушке');
    for (const t of ['Виды потолков', 'Помещения', 'Услуги', 'Цены', 'Портфолио', 'Акции', 'Блог', 'Для бизнеса', 'Контакты']) assert.ok(clean.includes(`>${t}</a>`), `меню: ${t}`);
    assert.match(clean, /class="burger"/);
    assert.match(clean, /data-open="dlg-callback"[^>]*>Заказать звонок/);
    assert.match(clean, /<footer class="site-footer">/);
    assert.match(clean, /© Натяжные потолки, 2026/);
    assert.match(clean, /class="fab-btn"/);
    assert.match(clean, /class="proto-note"/);
    if (file !== 'glavnaya.html') assert.match(clean, /class="breadcrumbs/);
  });

  test(`${file}: набор форм совпадает с контрактом`, () => {
    const ids = forms.map((f) => f.a['data-form']);
    assert.ok(ids.every(Boolean), 'у каждой <form> есть data-form');
    assert.deepEqual([...new Set(ids)].sort(), [...page.forms].sort());
    assert.equal(ids.length, new Set(ids).size, 'форма не дублируется');
  });

  for (const f of forms) {
    const id = f.a['data-form'];
    const spec = FORMS[id];
    if (!spec) continue;
    test(`${file}: форма ${id} — атрибуты, поля, скрытые поля, цели`, () => {
      assert.equal(f.a.method, 'post');
      assert.equal(f.a.action, '/index.php?route=api/np/lead');
      assert.equal(f.a['data-goal'], spec.goals.join(' '));
      const ctrls = controlsOf(f.body).filter((c) => c.a.name);
      const byName = {};
      for (const c of ctrls) (byName[c.a.name] ||= []).push(c);
      const hiddenNames = new Set([...C.hidden_fields, ...(spec.hidden || [])]);
      // видимые поля — ровно forms[].fields
      const visible = Object.keys(byName).filter((n) => !hiddenNames.has(n));
      assert.deepEqual(visible.sort(), spec.fields.map((x) => x.name).sort(), 'имена полей');
      for (const fd of spec.fields) {
        for (const c of byName[fd.name]) {
          assert.equal('required' in c.a, fd.required, `${fd.name}: required должен быть ${fd.required}`);
          assert.notEqual(c.a.type, 'hidden', `${fd.name} не должно быть hidden`);
        }
      }
      const consent = byName.consent[0];
      assert.equal(consent.a.type, 'checkbox');
      assert.match(f.body, /href="\/politika-konfidencialnosti\/"/);
      for (const h of hiddenNames) {
        assert.ok(byName[h], `нет скрытого поля ${h}`);
        assert.equal(byName[h].length, 1, `${h} дублируется`);
        const a = byName[h][0].a;
        if (h === 'website') {
          assert.equal(a.type, 'text');
          assert.equal(a.tabindex, '-1');
          assert.equal(a.autocomplete, 'off');
        } else {
          assert.equal(a.type, 'hidden', `${h} должно быть type=hidden`);
        }
      }
      assert.equal(byName.form_id[0].a.value, id);
      assert.match(f.body, /type="submit"/);
    });
  }

  test(`${file}: цели Метрики — только разрешённые, все цели страницы на месте`, () => {
    const allowed = new Set([...page.goals, ...page.forms.flatMap((id) => FORMS[id].goals)]);
    const found = goalsOf(src);
    for (const g of found) assert.ok(allowed.has(g), `лишняя цель ${g}`);
    for (const g of page.goals) assert.ok(found.has(g), `нет цели ${g}`);
    assert.match(clean, /href="tel:\+79969771843"[^>]*data-goal="click_phone"/);
    assert.match(clean, /data-goal="chat_open"/);
  });

  test(`${file}: нет внешних ресурсов`, () => {
    assert.doesNotMatch(clean, /\s(?:src|href|action|poster|srcset)\s*=\s*"(?:https?:)?\/\//i);
    assert.doesNotMatch(clean, /url\(\s*['"]?(?:https?:)?\/\//i);
  });

  test(`${file}: относительные ссылки на .html и якоря разрешаются`, () => {
    const ids = new Set([...clean.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    for (const m of clean.matchAll(/\shref="([^"]*)"/g)) {
      const href = m[1];
      if (href.startsWith('#') && href.length > 1) { assert.ok(ids.has(href.slice(1)), `якорь ${href}`); continue; }
      const mm = href.match(/^([^:#?]+\.html)(#.*)?$/);
      if (!mm) continue;
      const target = resolve(PROTO, mm[1]);
      if (mm[1].startsWith('crm/') && !existsSync(resolve(PROTO, 'crm', 'index.html'))) continue; // CRM делает другой агент
      assert.ok(existsSync(target), `битая ссылка ${href}`);
    }
  });

  test(`${file}: id уникальны`, () => {
    const ids = [...clean.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
    assert.deepEqual(dup, []);
    for (const m of clean.matchAll(/\s(?:for|aria-controls|aria-labelledby|list)="([^"]+)"/g)) assert.ok(ids.includes(m[1]), `ссылка на несуществующий id ${m[1]}`);
  });
}

// ---------- Отдельные требования ТЗ ----------
test('metro.html: поиск вне формы, линии с якорями, МЦК и МЦД, ≤ 150 КБ', () => {
  const s = read('metro.html');
  assert.ok(Buffer.byteLength(s) <= 150 * 1024);
  assert.match(s, /<h1>Натяжные потолки у метро Москвы<\/h1>/);
  const search = s.match(/<input[^>]*id="metro-q"[^>]*>/)[0];
  assert.match(search, /data-goal="metro_search"/);
  const before = s.slice(0, s.indexOf('id="metro-q"'));
  assert.ok(before.lastIndexOf('<form') <= before.lastIndexOf('</form>'), 'поиск не внутри <form>');
  for (const n of ['1', '8a', '11', '14', '15', 'd1', 'd4']) assert.match(s, new RegExp(`<section class="metro-line" id="line-${n}"`));
  const lis = (s.match(/<li data-geo=/g) || []).length;
  assert.equal(lis, 450, 'все 450 строк appendix/metro-stations.csv');
  assert.match(s, /Работаем по всей Москве и ближнему Подмосковью/);
});
test('kalkulyator.html: пример ТЗ 23 510 ₽, рассрочка, примечание, липкая панель', () => {
  const s = read('kalkulyator.html');
  assert.match(s, /≈ 23 510 ₽/);
  assert.match(s, /2 939 ₽/);
  assert.match(s, /Предварительный расчёт\. Точная цена фиксируется в договоре после бесплатного замера/);
  assert.match(s, /Зафиксировать цену и вызвать замерщика/);
  assert.match(s, /class="calc-sticky"/);
  assert.match(s, /name="calc_payload"/);
});
test('3D-сцена: 5 шагов и 2D-запасной вариант на главной и странице вида', () => {
  for (const f of ['glavnaya.html', 'vid-potolka.html']) {
    const s = read(f);
    assert.equal((s.match(/<b>Шаг \d\./g) || []).length, 5, f);
    assert.match(s, /class="fallback-strip"/);
    for (const h of ['spot', 'chandelier', 'lightLine', 'canvas', 'floatingProfile']) assert.match(s, new RegExp(`data-hotspot="${h}"`));
  }
  for (const f of ['pomeshchenie.html', 'usluga.html']) assert.doesNotMatch(read(f), /class="scene3d"/, f);
});
test('посадочные: порядок блоков ТЗ 2.3.5', () => {
  const order = { 'vid-potolka.html': ['hero', 'calc', 'ceiling3d', 'gallery', 'text', 'prices', 'process', 'reviews', 'faq', 'relink', 'zamer'],
    'pomeshchenie.html': ['hero', 'calc', 'gallery', 'text', 'prices', 'process', 'reviews', 'faq', 'relink', 'zamer'] };
  for (const [f, ids] of Object.entries(order)) {
    const s = read(f);
    const pos = ids.map((id) => s.indexOf(`id="${id}"`));
    assert.ok(pos.every((p) => p > 0), `${f}: все блоки есть`);
    assert.deepEqual([...pos].sort((a, b) => a - b), pos, `${f}: порядок блоков`);
    assert.ok(s.indexOf('class="breadcrumbs') < pos[0]);
    assert.match(s, /fetchpriority|LCP/);
  }
});

// ---------- Замечания заказчика 02.12.2026 (issue #9) ----------
const PAGE_FILES = C.pages.map((p) => p.file);
const footerOf = (s) => (s.match(/<footer class="site-footer">[\s\S]*?<\/footer>/) || [''])[0];

test('бренд: нет «НАКЕТАНО»/naketano ни в одном файле прототипов (включая CRM и assets)', () => {
  const files = ['index.html', ...PAGE_FILES, 'assets/proto.css', 'assets/proto.js', 'assets/geo.js',
    'crm/index.html', 'crm/kanban.html', 'crm/sdelka.html', 'crm/kalendar.html', 'crm/zamershchik.html', 'crm/assets/crm.css'];
  for (const f of files) {
    if (!existsSync(resolve(PROTO, f))) continue;
    assert.doesNotMatch(read(f), /накетано|naketano/i, f);
  }
  for (const f of ['crm/index.html', 'crm/kanban.html', 'crm/sdelka.html', 'crm/kalendar.html', 'crm/zamershchik.html']) {
    if (existsSync(resolve(PROTO, f))) assert.match(read(f), /Натяжные потолки · CRM/, f);
  }
});

test('подвал: одинаковый на всех 11 шаблонах, 5 колонок со ссылками на шаблоны', () => {
  const ref = footerOf(read('glavnaya.html'));
  assert.ok(ref.length > 500);
  for (const f of PAGE_FILES) assert.equal(footerOf(read(f)), ref, `${f}: подвал отличается от главной`);
  assert.equal((ref.match(/class="fc fc-\d/g) || []).length, 5);
  for (const f of PAGE_FILES) if (f !== 'glavnaya.html') assert.match(ref, new RegExp(`href="${f.replace('.', '\\.')}"`), `в подвале нет ссылки на ${f}`);
  assert.match(ref, /минимальный заказ \(выезд мастера или бригады\) — 15 000 ₽/);
});

test('мессенджеры: TG и WA — SVG-иконки с доступным именем, без текстовых «TG»/«WA»', () => {
  for (const f of PAGE_FILES) {
    const s = strip(read(f));
    for (const m of s.matchAll(/<a class="msg-link msg-(tg|wa)"[^>]*>([\s\S]*?)<\/a>/g)) {
      assert.match(m[2], /<svg class="ico"[^>]*aria-hidden="true"/, `${f}: ${m[1]} без svg`);
      assert.match(m[2], /<span class="sr-only">(Telegram|WhatsApp)<\/span>/, `${f}: ${m[1]} без имени`);
    }
    assert.doesNotMatch(s, />\s*(TG|WA)\s*<\/a>/, `${f}: текстовая кнопка TG/WA`);
  }
});

test('мессенджеры: оригинальные значки WhatsApp и Telegram — те же глифы, что в теме potolki (задача #9)', () => {
  const header = readFileSync(resolve(PROTO, '../staging/theme/potolki/template/common/header.twig'), 'utf8');
  const glyph = (id) => header.match(new RegExp(`<symbol id="${id}"[^>]*>([\\s\\S]*?)</symbol>`))[1];
  const wa = glyph('np-i-wa');
  const tg = glyph('np-i-tg');
  assert.match(wa, /fill="#25D366"/);
  assert.match(tg, /fill="#2AABEE"/);
  for (const f of PAGE_FILES) {
    const s = read(f);
    for (const m of s.matchAll(/<svg class="ico"[^>]*>((?:(?!<\/svg>)[\s\S])*)<\/svg>\s*(?:<span class="sr-only">)?(WhatsApp|Telegram)/g)) {
      assert.equal(m[1], m[2] === 'WhatsApp' ? wa : tg, `${f}: значок ${m[2]} не оригинальный`);
    }
    assert.doesNotMatch(s, /M12 5\.4a6\.6|M5\.4 11\.8l11\.6/, `${f}: упрощённый значок мессенджера`);
  }
});

test('минимальный заказ 15 000 ₽: калькулятор прототипа и страницы с калькулятором', () => {
  const js = read('assets/proto.js');
  assert.match(js, /MIN_ORDER = 15000/);
  assert.doesNotMatch(js, /Math\.max\(\s*6000/);
  for (const f of ['glavnaya.html', 'vid-potolka.html', 'pomeshchenie.html', 'kalkulyator.html']) {
    assert.match(read(f), /data-calc-min[^>]*>Минимальный заказ \(выезд мастера или бригады\) — 15 000 ₽/, f);
  }
});

test('главная: длинный лендинг — все блоки по порядку, заявка прямо под итогом калькулятора, без выдуманных отзывов', () => {
  const s = strip(read('glavnaya.html'));
  const ids = ['hero', 'advantages', 'ceiling3d', 'types', 'rooms', 'calc', 'process', 'gallery', 'prices', 'guarantees',
    'materials', 'lighting', 'faq', 'reviews', 'geo', 'blog', 'zamer'];
  const pos = ids.map((id) => { const m = s.match(new RegExp(`<section class="[^"]*" id="${id}">`)); return m ? m.index : -1; });
  ids.forEach((id, i) => assert.ok(pos[i] > 0, `нет блока #${id}`));
  assert.deepEqual([...pos].sort((a, b) => a - b), pos, 'порядок блоков');
  // форма calc — внутри итога калькулятора, всплывающего окна нет
  const aside = s.match(/<aside class="calc-result"[\s\S]*?<\/aside>/)[0];
  assert.match(aside, /<form class="form calc-lead" data-form="calc"/);
  for (const n of ['name', 'phone', 'comment', 'consent', 'calc_payload']) assert.match(aside, new RegExp(`name="${n}"`));
  assert.doesNotMatch(s, /id="dlg-calc"|data-open="dlg-calc"/);
  // цены «от» у всех видов потолков
  const types = s.match(/<section class="sec " id="types">[\s\S]*?<\/section>/)[0];
  const metas = [...types.matchAll(/<span class="meta[^"]*">([\s\S]*?)<\/span>/g)].map((m) => m[1]);
  assert.ok(metas.length >= 8);
  for (const m of metas) assert.match(m, /^от /, `цена без «от»: ${m}`);
  assert.match(s, /class="price-table"/);
  assert.match(s, /class="reviews-ph"/);
  assert.doesNotMatch(s, /class="review"|★/, 'на главной нет выдуманных отзывов');
  assert.match(s, /<ul class="station-chips">[\s\S]*?href="metro\.html/);
});

test('метро: баннер геолокации, geo.js раньше proto.js, превью линий', () => {
  const s = read('metro.html');
  assert.match(s, /id="geo-banner" data-geo-banner/);
  assert.match(s, /data-geo-locate/);
  assert.match(s, /data-geo-choose[^>]*hidden/);
  assert.ok(s.indexOf('src="assets/geo.js"') > 0 && s.indexOf('src="assets/geo.js"') < s.indexOf('src="assets/proto.js"'));
  assert.match(s, /id="line-preview"[^>]*aria-live="polite"/);
  assert.ok((s.match(/<a [^>]*data-line="line-/g) || []).length >= 20, 'метки линий с data-line');
});
