// Проверки дизайна этапа 3 (ТЗ 2.7.1, 2.6.12, флажок F3): токены, контраст, движение, SEO-блоки макетов,
// шутки 2.1.3, CTA, стиль 3D-сцены. Без браузера и зависимостей — разбор регулярками.
//   node --test site/design/tests/design.test.mjs
// Проверки в браузере (отрисованный контраст, вычисленные анимации, пути юзабилити-теста) — experiments/*.mjs,
// список — site/design/index.html#proverka.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOKENS, ratio, STYLE3D, PAGES_WITH_GEN, fill } from '../build-sistema.mjs';
import { JOKES, PAGES, buildAll } from '../build-maketi.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DESIGN = resolve(HERE, '..');
const ROOT = resolve(DESIGN, '..', '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
const cssVars = (css) => {
  const root = css.match(/:root\s*\{([\s\S]*?)\n\}/)[1];
  return Object.fromEntries([...root.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};

const DESIGN_CSS = read('site/design/assets/design.css');
const DESIGN_JS = read('site/design/assets/design.js');
const VARS = cssVars(DESIGN_CSS);
const MAKETI = readdirSync(join(DESIGN, 'maketi')).filter((f) => f.endsWith('.html'));
const M = Object.fromEntries(MAKETI.map((f) => [f.replace('.html', ''), strip(readFileSync(join(DESIGN, 'maketi', f), 'utf8'))]));
const DS_PAGES = readdirSync(DESIGN).filter((f) => f.endsWith('.html'));
const LAYOUTS = MAKETI.filter((f) => f !== 'index.html').map((f) => f.replace('.html', ''));

// ---------- Токены ----------
test('токены: цвета tokens.json = переменные :root в design.css', () => {
  for (const [name, { value }] of Object.entries(TOKENS.colors)) {
    assert.equal(VARS[name]?.toUpperCase(), value.toUpperCase(), `--${name}`);
  }
});

test('токены: общие цвета темы potolki.css (ocStore) совпадают с tokens.json', () => {
  const theme = cssVars(read('site/staging/theme/potolki/stylesheet/potolki.css'));
  const shared = Object.keys(TOKENS.colors).filter((k) => k in theme);
  assert.ok(shared.length >= 12, `общих цветов мало: ${shared.join(', ')}`);
  for (const k of shared) assert.equal(theme[k].toUpperCase(), TOKENS.colors[k].value.toUpperCase(), `--${k} в potolki.css`);
});

test('токены: радиусы, длительности и кривые движения = design.css', () => {
  for (const [k, v] of Object.entries(TOKENS.radius)) assert.equal(VARS[`radius-${k}`], `${v}px`, `--radius-${k}`);
  for (const [k, v] of Object.entries(TOKENS.motion.durations)) {
    assert.equal(VARS[`dur-${k}`], `${v}ms`, `--dur-${k}`);
    assert.ok(v <= TOKENS.motion.maxDurationMs, `--dur-${k} ${v} > ${TOKENS.motion.maxDurationMs}`);
  }
  for (const [k, v] of Object.entries(TOKENS.motion.easings)) assert.equal(VARS[`ease-${k}`], v, `--ease-${k}`);
});

// ---------- Контраст (F3 п. 6) ----------
test('контраст: все пары tokens.json проходят свою норму (текст ≥ 4,5:1)', () => {
  assert.ok(TOKENS.contrast.length >= 20);
  for (const { fg, bg, min, use } of TOKENS.contrast) {
    assert.ok(TOKENS.colors[fg] && TOKENS.colors[bg], `${fg}/${bg}: нет цвета`);
    assert.ok([3, 4.5, 7].includes(min), `${fg}/${bg}: норма ${min}`);
    const k = ratio(fg, bg);
    assert.ok(k + 0.005 >= min, `${fg} на ${bg} (${use}): ${k.toFixed(2)} < ${min}`);
  }
});

test('контраст: на тёмном фоне янтарная кнопка — с тёмным текстом (было 2:1 белым)', () => {
  assert.match(DESIGN_CSS, /\.sec-dark a\.btn-accent[^{]*\{[^}]*color:\s*var\(--(ink|graphite-900)\)/);
  assert.ok(ratio('ink', 'cta') >= 4.5);
});

// ---------- Движение (ТЗ 2.6.12 п. 4, V8) ----------
test('движение: переходы только transform и opacity', () => {
  const allowed = new Set(TOKENS.motion.properties);
  for (const m of DESIGN_CSS.matchAll(/transition-property:\s*([^;}]+)/g)) {
    for (const p of m[1].split(',').map((s) => s.trim())) assert.ok(allowed.has(p), `transition-property: ${p}`);
  }
  for (const m of DESIGN_CSS.matchAll(/transition:\s*([^;}]+)/g)) {
    if (m[1].trim() === 'none') continue;
    for (const part of m[1].split(/,(?![^(]*\))/)) {
      const p = part.trim().split(/\s+/)[0];
      assert.ok(allowed.has(p), `transition: ${m[1].trim()}`);
    }
  }
});

test('движение: ключевые кадры анимируют только transform и opacity', () => {
  const frames = [...DESIGN_CSS.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)];
  assert.ok(frames.length >= 5);
  for (const [, name, body] of frames) {
    for (const d of body.matchAll(/([\w-]+)\s*:/g)) assert.ok(['transform', 'opacity'].includes(d[1]), `@keyframes ${name}: ${d[1]}`);
  }
});

test('движение: длительности ≤ 400 мс (кроме бесконечных спиннера и пульса точек)', () => {
  const LOOPS = /np-spin|np-ping/;
  for (const line of DESIGN_CSS.split('\n')) {
    if (LOOPS.test(line) && /infinite/.test(line)) continue;
    for (const m of line.matchAll(/(\d+(?:\.\d+)?)ms/g)) assert.ok(+m[1] <= 400, `${m[0]}: ${line.trim().slice(0, 120)}`);
    for (const m of line.matchAll(/(?<![\w.-])(\d+(?:\.\d+)?)s\b/g)) assert.ok(+m[1] * 1000 <= 400, `${m[0]}: ${line.trim().slice(0, 120)}`);
  }
  // бесконечные — только спиннер «Отправляем» и пульс точек 3D-сцены
  for (const m of DESIGN_CSS.matchAll(/animation:\s*([\w-]+)[^;]*infinite/g)) assert.match(m[1], LOOPS);
});

test('движение: отключается при prefers-reduced-motion; design.js держит 400 мс и параллакс ≤ 10 %', () => {
  const block = DESIGN_CSS.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(block, 'нет блока prefers-reduced-motion');
  assert.match(block[1], /animation-duration:\s*1ms !important/);
  assert.match(block[1], /transition-duration:\s*1ms !important/);
  assert.match(DESIGN_JS, /var MAX_MS = 400;/);
  assert.equal(TOKENS.motion.maxDurationMs, 400);
  assert.match(DESIGN_JS, /prefers-reduced-motion/);
  assert.match(DESIGN_JS, new RegExp(`r\\.height \\* ${TOKENS.motion.parallaxMax}\\b`));
  // ступенька появления M2: base 320 + 40 × (n − 1) ≤ 400
  const step = DESIGN_JS.match(/% (\d+);/), delay = DESIGN_JS.match(/\(idx \* (\d+)\) \+ 'ms'/);
  assert.ok(step && delay, 'нет ступеньки появления в design.js');
  assert.ok(TOKENS.motion.durations.base + (+step[1] - 1) * +delay[1] <= 400, `ступенька ${step[1]} × ${delay[1]} мс > 400`);
});

// ---------- Макеты: сборка и SEO-блоки (F3 п. 7) ----------
test('сборка: макеты и страницы дизайн-системы совпадают с генераторами', () => {
  const files = buildAll();
  assert.deepEqual(Object.keys(files).sort(), [...MAKETI].sort(), 'лишние или недостающие макеты');
  for (const [f, s] of Object.entries(files)) assert.equal(readFileSync(join(DESIGN, 'maketi', f), 'utf8'), s, `${f}: node site/design/build-maketi.mjs`);
  for (const f of PAGES_WITH_GEN) {
    assert.ok(existsSync(join(DESIGN, f)), `нет ${f}`);
    const src = readFileSync(join(DESIGN, f), 'utf8');
    assert.equal(fill(src, f), src, `${f}: node site/design/build-sistema.mjs`);
  }
  assert.ok(PAGES_WITH_GEN.includes('index.html'), 'входная страница этапа 3 не в навигации');
});

test('макеты: 11 шаблонов + 404 + «Спасибо», по одному H1', () => {
  for (const p of [...PAGES, '404', 'spasibo']) {
    assert.ok(M[p], `нет макета ${p}`);
    assert.equal((M[p].match(/<h1\b/g) || []).length, 1, `${p}: H1`);
  }
});

const has = (p, id) => new RegExp(`\\sid="${id}"`).test(M[p]);
test('макеты: посадочные (ТЗ 2.3.5) — SEO-текст, FAQ и перелинковка', () => {
  for (const p of ['vid-potolka', 'pomeshchenie', 'usluga', 'dlya-biznesa']) {
    for (const id of ['text', 'faq', 'relink']) assert.ok(has(p, id), `${p}: нет #${id}`);
    const text = M[p].match(/<section[^>]*id="text"[\s\S]*?<\/section>/)[0];
    for (const re of [/<h2\b/, /<h3\b/, /<table\b/]) assert.match(text, re, `${p}: в SEO-тексте нет ${re.source}`);
  }
  // тип потолка и помещение — полная структура SEO-текста 2.3.5 п. 5
  for (const p of ['vid-potolka', 'pomeshchenie']) {
    const text = M[p].match(/<section[^>]*id="text"[\s\S]*?<\/section>/)[0];
    for (const re of [/Плюсы/, /Минусы/, /[Кк]ому подходит/]) assert.match(text, re, `${p}: в SEO-тексте нет «${re.source}»`);
  }
  for (const p of ['glavnaya', 'kalkulyator']) assert.ok(has(p, 'faq'), `${p}: нет FAQ`);
});

test('макеты: «Метро» по ТЗ 2.3.6 — гео-ссылки районов и FAQ, без сгенерированных абзацев', () => {
  assert.ok(has('metro', 'areas') && has('metro', 'faq'));
  assert.ok(!has('metro', 'text'));
  assert.doesNotMatch(M.metro, /Натяжные потолки у метро [А-ЯЁ][а-яё]+\s*<\/p>/);
});

test('макеты и страницы дизайн-системы: noindex и без внешних ресурсов', () => {
  const all = { ...Object.fromEntries(MAKETI.map((f) => ['maketi/' + f, M[f.replace('.html', '')]])), ...Object.fromEntries(DS_PAGES.map((f) => [f, readFileSync(join(DESIGN, f), 'utf8')])) };
  for (const [f, s] of Object.entries(all)) {
    assert.match(s, /<meta name="robots" content="noindex/, `${f}: нет noindex`);
    const ext = [...s.matchAll(/\s(?:src|href|poster|action)="(https?:)?\/\/([^"/]+)/g)].map((m) => m[2]);
    assert.deepEqual(ext, [], `${f}: внешние ресурсы`);
  }
});

// ---------- CTA на каждом экране (принцип 6, V8) ----------
test('CTA: «Рассчитать» и «Вызвать замерщика» в шапке, нижняя панель и окно замерщика на всех макетах', () => {
  for (const p of LAYOUTS) {
    assert.match(M[p], /class="btn btn-sm header-calc"[^>]*>Рассчитать</, `${p}: шапка «Рассчитать»`);
    assert.match(M[p], /class="btn btn-sm header-cb"[^>]*data-open="dlg-zamer"[^>]*>Вызвать замерщика</, `${p}: шапка «Вызвать замерщика»`);
    assert.match(M[p], /<nav class="bottom-bar"/, `${p}: нижняя панель`);
    assert.match(M[p], /<dialog class="dialog" id="dlg-zamer"/, `${p}: окно замерщика`);
    assert.match(M[p], /class="btn btn-accent\b/, `${p}: нет главной (янтарной) кнопки`);
  }
  const hero = M.glavnaya.match(/<section[^>]*id="hero"[\s\S]*?<\/section>/)[0];
  assert.match(hero, /class="btn btn-accent" href="#calc">Рассчитать стоимость</);
  assert.match(hero, /href="#zamer" data-open="dlg-zamer"[^>]*>Вызвать замерщика</);
  assert.match(M.glavnaya, /<figure class="timelapse">/, 'главная: таймлапс монтажа (принцип 5)');
});

test('примерка цвета использует маски потолка на шести фотографиях', () => {
  const rooms = [...M.glavnaya.matchAll(/data-room-id="([^"]+)" style="--ceiling:polygon\([^)]+\)">\s*<img src="([^"]+)"/g)];
  assert.equal(rooms.length, 6);
  assert.equal(new Set(rooms.map(([, , src]) => src)).size, 6);
  for (const [, id, src] of rooms) {
    assert.ok(existsSync(resolve(DESIGN, 'maketi', src)), `нет фотографии ${id}`);
    assert.ok(M.glavnaya.includes(`data-room="${id}"`), `нет переключателя ${id}`);
  }
});

// ---------- Шутки ТЗ 2.1.3 (Q20) ----------
test('шутки: тексты совпадают с таблицей ТЗ 2.1.3', () => {
  const tz = read('docs/TZ.md').split('### 2.1.3.')[1].split('### 2.1.4.')[0];
  const rows = Object.fromEntries([...tz.matchAll(/^\| (\d) \| «(.+?)» \|/gm)].map((m) => [m[1], m[2]]));
  assert.deepEqual(Object.keys(rows), Object.keys(JOKES));
  for (const [n, t] of Object.entries(JOKES)) assert.equal(rows[n], t, `шутка ${n}`);
});

const jokesOf = (s) => [...s.matchAll(/<(\w+)[^>]*\bdata-joke="(\d+)"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ n: m[2], text: m[3].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), at: m.index }));
test('шутки: только из списка, текст как в ТЗ, не в шапке, формах, подвале и SEO-тексте', () => {
  for (const p of LAYOUTS) {
    for (const j of jokesOf(M[p])) {
      assert.ok(JOKES[j.n], `${p}: шутка ${j.n} не из списка`);
      assert.ok(j.text.includes(JOKES[j.n].replace(/[«»]/g, '')), `${p}: шутка ${j.n} — «${j.text}»`);
    }
    for (const re of [/<header\b[\s\S]*?<\/header>/g, /<form\b[\s\S]*?<\/form>/g, /<footer\b[\s\S]*?<\/footer>/g, /<section[^>]*id="text"[\s\S]*?<\/section>/g, /<dialog\b[\s\S]*?<\/dialog>/g]) {
      for (const m of M[p].matchAll(re)) assert.doesNotMatch(m[0], /data-joke=/, `${p}: шутка внутри ${m[0].slice(0, 30)}`);
    }
  }
});

test('шутки: семь утверждённых текстов, без шутки 8 и не больше одной на блок', () => {
  for (const p of LAYOUTS) {
    for (const chunk of M[p].split(/<section\b/)) assert.ok((chunk.match(/data-joke=/g) || []).length <= 1, `${p}: две шутки в одном блоке`);
  }
  assert.deepEqual(Object.keys(JOKES), ['1', '2', '3', '4', '5', '6', '7']);
  const concept = readFileSync(join(DESIGN, 'koncept.html'), 'utf8');
  const conceptJokes = concept.match(/<section[^>]*id="shutki"[\s\S]*?<\/section>/)?.[0] ?? '';
  assert.deepEqual([...conceptJokes.matchAll(/<td class="num">(\d+)<\/td>/g)].map((match) => match[1]), ['1', '4', '3', '2', '7']);
  assert.deepEqual(jokesOf(M.glavnaya).map((j) => j.n), ['1', '4', '3', '2', '7']);
  for (const p of ['404', 'spasibo']) assert.deepEqual(jokesOf(M[p]).map((j) => j.n), ['6'], p);
  for (const p of ['kontakty', 'statya', 'dlya-biznesa']) assert.deepEqual(jokesOf(M[p]), [], `${p}: серьёзная страница без шуток`);
});

// ---------- Видео движения ----------
test('движение: каждое видео из video.json — webm и постер webp', () => {
  const list = JSON.parse(readFileSync(join(DESIGN, 'video', 'video.json'), 'utf8'));
  assert.ok(list.length >= 5);
  for (const v of list) for (const ext of ['webm', 'webp']) assert.ok(existsSync(join(DESIGN, 'video', `${v.id}.${ext}`)), `${v.id}.${ext}`);
});

// ---------- Стиль 3D-сцены (ТЗ 2.6.11, F3 п. 4) ----------
test('3D-стиль: материалы, свет и рендер из 3d-stil.json — те же, что в прототипе room3d.mjs', () => {
  const room = read('examples/ceiling-3d/room3d.mjs');
  for (const m of STYLE3D.materials) {
    const line = room.match(new RegExp(`^\\s*${m.id}: std\\([^\\n]*`, 'm'));
    assert.ok(line, `room3d.mjs: нет материала ${m.id}`);
    assert.ok(line[0].toLowerCase().includes(`color: '${m.color.toLowerCase()}'`), `${m.id}: цвет ${m.color}`);
    assert.ok(line[0].includes(`roughness: ${m.roughness}`), `${m.id}: roughness ${m.roughness}`);
    if (m.metalness) assert.ok(line[0].includes(`metalness: ${m.metalness}`), `${m.id}: metalness ${m.metalness}`);
  }
  for (const l of STYLE3D.lights) for (const c of [l.color, l.ground].filter(Boolean)) assert.ok(room.toLowerCase().includes(`'${c.toLowerCase()}'`), `${l.id}: свет ${c}`);
  for (const [id, f] of Object.entries(STYLE3D.film.finishes)) {
    const line = room.match(new RegExp(`^\\s*${id}: \\{[^\\n]*`, 'm'))[0];
    for (const k of ['roughness', 'clearcoat', 'clearcoatRoughness']) if (k in f) assert.ok(line.includes(`${k}: ${f[k]},`), `${id}: ${k} ${f[k]}`);
  }
  const R = STYLE3D.renderer;
  assert.ok(room.includes(`THREE.${R.toneMapping};`));
  assert.ok(room.includes(`toneMappingExposure = ${R.toneMappingExposure};`));
  assert.ok(room.includes(`new ${R.environment}()`));
  assert.ok(room.includes(`environmentIntensity = ${R.environmentIntensity};`));
  assert.ok(room.includes(`UnrealBloomPass(new THREE.Vector2(256, 256), ${R.bloom.strength}, ${R.bloom.radius}, ${R.bloom.threshold.toFixed(1)})`));
  assert.ok(room.includes(`maxPixelRatio = ${R.maxPixelRatio}`));
  assert.ok(room.includes(`new THREE.Color('${STYLE3D.palette.cut.value}')`), 'фон разреза');
});

test('3D-стиль: точки в цветах бренда, без кораллового и синего', () => {
  const css = read('examples/ceiling-3d/style.css').toLowerCase();
  for (const [id, h] of Object.entries(STYLE3D.hotspots)) {
    if (typeof h !== 'object') continue;
    for (const c of [h.fill, h.markColor]) assert.ok(css.includes(c.toLowerCase()), `${id}: ${c} нет в style.css`);
  }
  assert.ok(css.includes(STYLE3D.hotspots.focus.toLowerCase()), 'цвет фокуса');
  assert.equal(STYLE3D.palette.stage.value.toUpperCase(), TOKENS.colors[STYLE3D.palette.stage.token].value.toUpperCase());
  assert.equal(STYLE3D.palette.led.value.toUpperCase(), TOKENS.colors[STYLE3D.palette.led.token].value.toUpperCase());
  for (const f of ['examples/ceiling-3d/style.css', 'examples/ceiling-3d/room3d.mjs', 'site/design/assets/design.css']) {
    assert.doesNotMatch(read(f), /#e2574c/i, `${f}: коралловый цвет старых точек`);
  }
});

test('шрифт: Manrope в 3 начертаниях брендбука — 400, 700, 800 (ТЗ 2.6.12 принцип 2: «2–3 начертания»)', () => {
  const ALLOWED = new Set(['400', '700', '800']);
  const files = ['site/design/assets/design.css', 'site/design/assets/sistema.css', 'site/prototypes/assets/proto.css', 'site/staging/theme/potolki/stylesheet/potolki.css'];
  for (const f of files) {
    // диапазон вариативного шрифта в @font-face (200 800) — не начертание, которое используется
    const css = read(f).replace(/@font-face\s*\{[^}]*\}/g, '');
    const used = [
      ...[...css.matchAll(/font-weight\s*:\s*(\d{3})/g)].map((m) => m[1]),
      ...[...css.matchAll(/font\s*:\s*(\d{3})\s/g)].map((m) => m[1]),
    ];
    for (const w of used) assert.ok(ALLOWED.has(w), `${f}: font-weight ${w} вне брендбука (400, 700, 800)`);
  }
  for (const [p, html] of Object.entries(M)) {
    for (const m of html.matchAll(/font-weight\s*:\s*(\d{3})/g)) assert.ok(ALLOWED.has(m[1]), `maketi/${p}.html: font-weight ${m[1]}`);
  }
});
