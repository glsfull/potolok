import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  validateConfig, scrollProgress, stepIndex, stepCamera, cameraAt, cameraPose, fitFov, projectPoint,
  hostPoint, hotspotPoints, sectionFrame, sectionOfStep, hotspotsForStep, priceFor, priceLabel,
  fallbackReason, createTracker, photoFrame, photoPoint, photoHotspots, GOALS, KINDS, KIND_LABELS, SECTIONS,
  POSTER_ASPECT, TEXTURES,
} from './scene.mjs';
import { DEFAULT_PRICING } from '../calculator/calculator.mjs';

const CONFIG = JSON.parse(readFileSync(new URL('./scene-config.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(CONFIG);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

test('конфигурация сцены валидна и все priceCode есть в прайсе калькулятора', () => {
  assert.deepEqual(validateConfig(CONFIG, DEFAULT_PRICING), []);
  for (const h of CONFIG.hotspots) {
    if (h.priceCode !== null) assert.ok(priceFor(DEFAULT_PRICING, h.priceCode), `${h.code}: нет цены ${h.priceCode}`);
  }
});

test('шаги в порядке, согласованном заказчиком 02.12.2026: комната → полотно → багет → парящий → ниша', () => {
  assert.equal(CONFIG.film, 'MSD');
  assert.deepEqual(CONFIG.steps.map((s) => s.id), ['room', 'canvas', 'baguette', 'floating', 'niche']);
  assert.equal(sectionOfStep(CONFIG.steps[0]), null);
  assert.equal(sectionOfStep(CONFIG.steps[2]), 'baguette');
  assert.equal(sectionOfStep(CONFIG.steps[3]), 'floating');
  assert.equal(sectionOfStep(CONFIG.steps[4]), 'niche');
  assert.ok(CONFIG.steps[1].explode > 0, 'на шаге «Полотно» полотно опущено');
});

test('точек 30–40, у каждого шага есть точки, позиции 0–100 %, названия не повторяются', () => {
  const hs = CONFIG.hotspots;
  assert.ok(hs.length >= 30 && hs.length <= 40, `точек: ${hs.length}`);
  for (const s of CONFIG.steps) assert.ok(hotspotsForStep(CONFIG, s.id).length >= 3, `мало точек на шаге ${s.id}`);
  for (const h of hs) {
    assert.ok(KINDS.includes(h.kind));
    for (const [l, t] of [[h.left, h.top], ...(h.copies || [])]) {
      assert.ok(l >= 0 && l <= 100 && t >= 0 && t <= 100, `${h.code}: ${l}, ${t}`);
    }
  }
  assert.equal(new Set(hs.map((h) => h.title)).size, hs.length);
  const codes = hs.map((h) => h.code);
  // пожелания заказчика: закладная под шкаф-купе, гардина; узлы и светильники из ТЗ
  for (const c of ['wardrobe', 'curtainRail', 'spot', 'chandelier', 'lightLine', 'track', 'baguette', 'harpoon', 'insert',
    'floatingProfile', 'ledStrip', 'niche', 'hiddenCornice', 'canvas', 'wiring', 'pipe']) {
    assert.ok(codes.includes(c), `нет точки ${c}`);
  }
  assert.ok(hs.filter((h) => h.kind === 'light').length >= 8);
});

test('точки шагов видны в кадре постера (их ракурс) и лежат внутри комнаты', () => {
  const { w, d, h } = CONFIG.room;
  for (const s of CONFIG.steps) {
    const cam = stepCamera(s);
    const pose = cameraPose(cam);
    for (const hs of hotspotsForStep(CONFIG, s.id)) {
      const pts = hotspotPoints(CONFIG.room, hs, cam.explode);
      for (const [x, y, z] of pts) {
        assert.ok(Math.abs(x) <= w / 2 + 1e-9 && Math.abs(z) <= d / 2 + 1e-9 && y >= 0 && y <= h, `${hs.code}: вне комнаты`);
      }
      // хотя бы одно положение точки — в кадре шага
      const seen = pts.some((p) => projectPoint(pose, { fov: cam.fov, aspect: POSTER_ASPECT }, p).visible);
      assert.ok(seen, `${hs.code} не видна на шаге ${s.id}`);
    }
  }
});

test('validateConfig ловит ошибки конфигурации', () => {
  assert.deepEqual(validateConfig(null), ['конфигурация должна быть объектом']);
  const cases = [
    [(c) => { c.version = 1; }, /версия/],
    [(c) => { c.film = 'Pongs'; }, /MSD/],
    [(c) => { c.room.h = 6; }, /room\.h/],
    [(c) => { c.steps[1].id = c.steps[0].id; }, /повтор id/],
    [(c) => { c.steps[0].camera.focus = [0, 0]; }, /camera/],
    [(c) => { c.steps[0].camera.fov = 140; }, /fov/],
    [(c) => { c.steps[0].explode = -1; }, /explode/],
    [(c) => { c.steps[2].highlight = ['baguette', 'niche']; }, /одного разреза/],
    [(c) => { c.steps[0].highlight = ['nope']; }, /неизвестный узел/],
    [(c) => { c.hotspots[0].copies = [[120, 10]]; }, /вне 0–100/],
    [(c) => { c.hotspots[0].kind = 'other'; }, /kind/],
    [(c) => { c.hotspots[0].host = 'floor'; }, /host/],
    [(c) => { c.hotspots[0].priceCode = 'items.noSuch'; }, /не найден в прайсе/],
    [(c) => { c.hotspots[0].url = 'https://example.com/x'; }, /url/],
    [(c) => { c.hotspots[0].steps = ['nope']; }, /неизвестный шаг «nope»/],
    [(c) => { c.hotspots = c.hotspots.filter((h) => !h.steps.includes('niche')); }, /шаг «niche»: нет ни одной точки/],
    [(c) => { c.hotspots[1].code = 'Bad-code'; }, /camelCase/],
    [(c) => { c.hotspots[1].code = c.hotspots[0].code; }, /повтор code/],
    [(c) => { c.hotspots.find((h) => h.host === 'niche').steps = ['room']; }, /видна только на шаге с этим разрезом/],
  ];
  for (const [mutate, re] of cases) {
    const c = clone();
    mutate(c);
    assert.match(validateConfig(c, DEFAULT_PRICING).join('\n'), re);
  }
  const photoCases = [
    [(c) => { delete c.steps[3].photo; }, /фото нужно всем шагам или ни одному/],
    [(c) => { c.steps[0].photo.src = 'https://example.com/a.jpg'; }, /src — файл photos/],
    [(c) => { c.steps[0].photo.width = 0; }, /width и height/],
    [(c) => { c.steps[0].photo.alt = ''; }, /alt/],
    [(c) => { c.steps[0].photo.focus = [50, 140]; }, /focus/],
    [(c) => { c.steps[0].photo.zoom = 4; }, /zoom/],
    [(c) => { c.steps[0].photo.text = 'коротко'; }, /text — текст шага/],
    [(c) => { c.steps[0].photo.spots = {}; }, /хотя бы одна точка/],
    [(c) => { c.steps[0].photo.spots.nope = [[1, 1]]; }, /неизвестная точка «nope»/],
    [(c) => { c.steps[0].photo.spots.niche = [[1, 1]]; }, /не показывается на шаге «room»/],
    [(c) => { c.steps[0].photo.spots.spot = [[10, 120]]; }, /позиция вне 0–100 %/],
    [(c) => { c.steps[1].photo.textures = { matte: 'photos/matte.webp' }; }, /textures — фото для/],
  ];
  for (const [mutate, re] of photoCases) {
    const c = clone();
    mutate(c);
    assert.match(validateConfig(c, DEFAULT_PRICING).join('\n'), re);
  }
  // без фото у всех шагов — тоже допустимо (тогда по умолчанию 3D/2D, как раньше)
  const noPhoto = clone();
  for (const st of noPhoto.steps) delete st.photo;
  assert.deepEqual(validateConfig(noPhoto, DEFAULT_PRICING), []);
  // null — «цена после замера», допустимо
  const free = clone();
  free.hotspots[0].priceCode = null;
  assert.deepEqual(validateConfig(free, DEFAULT_PRICING), []);
});

test('hostPoint: проценты поверхности и рамки разреза → метры', () => {
  const room = { w: 6, d: 4, h: 3, gap: 0.05, niche: 0.2 };
  assert.deepEqual(hostPoint(room, 'slab', 50, 50).map((v) => +v.toFixed(3)), [0, 2.988, 0]);
  assert.deepEqual(hostPoint(room, 'wallBack', 0, 100).map((v) => +v.toFixed(3)), [-3, 0, -1.988]);
  // полотно опускается на explode, а ширина полотна — без ниши
  const c = hostPoint(room, 'canvas', 100, 0, 0.5);
  near(c[0], 3 - 0.2);
  near(c[1], 3 - 0.05 - 0.5 - 0.012);
  // разрез: left — от стены в комнату, top — от плиты вниз
  const f = sectionFrame(room, 'baguette');
  const p = hostPoint(room, 'baguette', 100, 100);
  near(p[1], 3 - f.size[1]);
  near(p[2], -2 + f.size[0]);
  for (const s of SECTIONS) assert.ok(sectionFrame(room, s).cut);
  assert.equal(sectionFrame(room, 'canvas'), null);
  assert.throws(() => hostPoint(room, 'floor', 0, 0), RangeError);
  assert.equal(hotspotPoints(room, { host: 'slab', left: 0, top: 0, copies: [[10, 10], [20, 20]] }).length, 3);
});

test('scrollProgress и stepIndex делят прокрутку на равные отрезки', () => {
  assert.equal(scrollProgress(100, 5000, 1000), 0); // секция ещё ниже верха окна
  assert.equal(scrollProgress(-2000, 5000, 1000), 0.5);
  assert.equal(scrollProgress(-9000, 5000, 1000), 1);
  assert.equal(scrollProgress(-1, 500, 1000), 1); // секция ниже окна по высоте
  assert.equal(stepIndex(0, 5), 0);
  assert.equal(stepIndex(0.19, 5), 0);
  assert.equal(stepIndex(0.2, 5), 1);
  assert.equal(stepIndex(0.99, 5), 4);
  assert.equal(stepIndex(1, 5), 4);
  assert.equal(stepIndex(-3, 5), 0);
  assert.throws(() => stepIndex(0.5, 0), RangeError);
});

test('stepCamera и cameraAt: пауза на ракурсе шага, плавный переход, разрез заводится и убирается', () => {
  const steps = CONFIG.steps;
  const n = steps.length;
  for (let k = 0; k < n; k += 1) {
    const { cut, ...cam } = cameraAt(steps, (k + 0.5) / n);
    const { cut: want, ...pose } = stepCamera(steps[k]);
    assert.deepEqual(cam, pose);
    assert.equal(cam.explode, steps[k].explode);
    // на шаге без разреза плоскость разреза следующего шага уже выбрана, но ещё не заведена (strength 0)
    assert.equal(cut.strength, want.strength);
    if (want.host) assert.equal(cut.host, want.host);
  }
  // в пределах «паузы» камера не двигается
  assert.deepEqual(cameraAt(steps, (0.5 + 0.1) / n), cameraAt(steps, 0.5 / n));
  // на границе шагов — середина пути
  const mid = cameraAt(steps, 1 / n);
  near(mid.dist, (steps[0].camera.dist + steps[1].camera.dist) / 2);
  near(mid.explode, (steps[0].explode + steps[1].explode) / 2);
  // полотно → багет: разрез багета заводится; багет → парящий: сначала убирается багет, потом заводится парящий
  const toBag = cameraAt(steps, 2 / n);
  assert.equal(toBag.cut.host, 'baguette');
  near(toBag.cut.strength, 0.5);
  const early = cameraAt(steps, 2.9 / n);
  const late = cameraAt(steps, 3.1 / n);
  assert.equal(early.cut.host, 'baguette');
  assert.equal(late.cut.host, 'floating');
  assert.ok(early.cut.strength < 1 && late.cut.strength < 1);
  // поворот по кратчайшему пути
  const a = { ...steps[0], camera: { ...steps[0].camera, ry: 170 } };
  const b = { ...steps[1], camera: { ...steps[1].camera, ry: -170 } };
  near(Math.abs(cameraAt([a, b], 0.5).ry), 180);
  // края прокрутки и один шаг
  assert.equal(cameraAt(steps, 0).ry, steps[0].camera.ry);
  assert.equal(cameraAt(steps, 1).ry, steps[n - 1].camera.ry);
  assert.deepEqual(cameraAt([steps[2]], 0.7), stepCamera(steps[2]));
});

test('cameraPose и projectPoint: та же проекция, что у камеры Three.js', () => {
  const pose = cameraPose({ rx: 0, ry: 0, dist: 2, focus: [0, 1, 0] });
  assert.deepEqual(pose, { position: [0, 1, 2], target: [0, 1, 0] });
  const view = { fov: 90, aspect: 2 };
  // точка фокуса — в центре кадра
  const c = projectPoint(pose, view, [0, 1, 0]);
  assert.equal(c.left, 50);
  assert.equal(c.top, 50);
  near(c.depth, 2);
  assert.ok(c.visible);
  // fov 90°: на расстоянии 2 м край кадра по вертикали — ±2 м, по горизонтали — ±4 м
  const tr = projectPoint(pose, view, [4, 3, 0]);
  near(tr.left, 100);
  near(tr.top, 0);
  assert.equal(projectPoint(pose, view, [0, 1, 3]).visible, false); // за камерой
  assert.equal(projectPoint(pose, view, [5, 1, 0]).visible, false); // за краем кадра
  // сдвиг кадра (setViewOffset) двигает точки на ту же долю экрана
  near(projectPoint(pose, { ...view, shiftX: 0.1, shiftY: -0.2 }, [0, 1, 0]).left, 60);
  near(projectPoint(pose, { ...view, shiftX: 0.1, shiftY: -0.2 }, [0, 1, 0]).top, 30);
  // ry = 90 — камера справа от фокуса
  const right = cameraPose({ rx: 0, ry: 90, dist: 1, focus: [0, 0, 0] });
  near(right.position[0], 1);
  near(right.position[2], 0);
  // rx > 0 — камера ниже фокуса и смотрит вверх
  assert.ok(cameraPose({ rx: 30, ry: 0, dist: 1, focus: [0, 0, 0] }).position[1] < 0);
});

test('fitFov: на узком экране угол растёт, но не больше предела', () => {
  assert.equal(fitFov(50, 1.6), 50);
  assert.equal(fitFov(50, 2.2), 50);
  const narrow = fitFov(40, 1);
  assert.ok(narrow > 40 && narrow < 82);
  // по горизонтали влезает столько же, сколько на экране 16:10
  const half = (f) => Math.tan((f * Math.PI) / 360);
  near(half(narrow) * 1, half(40) * 1.6, 1e-9);
  assert.equal(fitFov(40, 0.5), 82); // телефон: упираемся в предел
  assert.equal(fitFov(70, 0.4), 82);
  assert.equal(fitFov(70, 0.4, 1.6, 75), 75);
});

test('hotspotsForStep: на шаге видны только его точки', () => {
  const niche = hotspotsForStep(CONFIG, 'niche').map((h) => h.code);
  assert.ok(niche.includes('niche'));
  assert.ok(!niche.includes('baguette'));
  assert.ok(hotspotsForStep(CONFIG, 'room').some((h) => h.code === 'chandelier'));
  assert.ok(hotspotsForStep(CONFIG, 'canvas').some((h) => h.code === 'wardrobe'));
  assert.deepEqual(hotspotsForStep(CONFIG, 'nope'), []);
});

test('цены в карточках — из прайса калькулятора (как на master-bobr.ru)', () => {
  assert.equal(priceLabel(DEFAULT_PRICING, 'canvas.matte'), 'от 319 ₽/м²');
  assert.equal(priceLabel(DEFAULT_PRICING, 'items.spotLight'), 'монтаж — 520 ₽/шт.');
  assert.equal(priceLabel(DEFAULT_PRICING, 'items.chandelier'), 'монтаж — 592 ₽/шт.');
  assert.equal(priceLabel(DEFAULT_PRICING, 'items.curtainNicheM'), 'монтаж — 276 ₽/пог. м');
  assert.equal(priceLabel(DEFAULT_PRICING, 'profile.floating'), 'монтаж — 1 600 ₽/пог. м');
  assert.equal(priceLabel(DEFAULT_PRICING, 'items.photoPrintM2'), 'монтаж — 2 200 ₽/м²');
  assert.equal(priceFor(DEFAULT_PRICING, 'insert.white').value, 60);
  assert.equal(priceLabel(DEFAULT_PRICING, 'items.unknown'), '');
  assert.equal(priceLabel(DEFAULT_PRICING, null), 'цена — после бесплатного замера');
  assert.equal(priceFor(DEFAULT_PRICING, 'wall'), null);
  assert.equal(priceFor(null, 'canvas.matte'), null);
});

test('подписи типов точек есть для каждого kind', () => {
  for (const k of KINDS) assert.ok(KIND_LABELS[k]);
});

test('fallbackReason: когда показывать 2D-вариант', () => {
  assert.equal(fallbackReason({}), null);
  assert.equal(fallbackReason({ supports3d: true, deviceMemory: 8 }), null);
  assert.equal(fallbackReason({ forced2d: true, loadError: true }), 'forced');
  assert.equal(fallbackReason({ loadError: true }), 'load-error');
  assert.equal(fallbackReason({ supports3d: false }), 'no-3d');
  assert.equal(fallbackReason({ reducedMotion: true }), 'reduced-motion');
  assert.equal(fallbackReason({ deviceMemory: 1 }), 'low-memory');
  assert.equal(fallbackReason({ deviceMemory: undefined }), null);
});

test('цели Метрики: engaged один раз, hotspot на каждый клик, fallback один раз', () => {
  const sent = [];
  const t = createTracker((goal, params) => sent.push([goal, params]));
  t.step(0, 5);
  t.step(3, 5);
  assert.equal(sent.length, 0);
  t.step(4, 5);
  t.step(4, 5);
  t.hotspot('spot');
  t.hotspot('niche');
  t.fallback('no-3d');
  t.fallback('forced');
  assert.deepEqual(sent, [
    [GOALS.engaged, { via: 'last-step' }],
    [GOALS.hotspot, { code: 'spot' }],
    [GOALS.hotspot, { code: 'niche' }],
    [GOALS.fallback, { reason: 'no-3d' }],
  ]);
  assert.deepEqual(GOALS, { engaged: 'ceiling3d_engaged', hotspot: 'ceiling3d_hotspot', fallback: 'ceiling3d_fallback' });
});

test('файлы прототипа: Three.js лежит у нас (vendor/, MIT), постеры всех шагов на месте, CDN не используется', () => {
  const dir = new URL('./', import.meta.url);
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  for (const target of Object.values(map.imports)) {
    assert.match(target, /^\.\/vendor\/three\//);
    if (!target.endsWith('/')) assert.ok(existsSync(new URL(target, dir)), target);
  }
  assert.match(readFileSync(new URL('vendor/three/LICENSE', dir), 'utf8'), /MIT License/);
  for (const s of CONFIG.steps) assert.ok(existsSync(new URL(`posters/${s.id}.webp`, dir)), `нет постера ${s.id}`);
  const room = readFileSync(new URL('room3d.mjs', dir), 'utf8');
  for (const m of room.matchAll(/from '([^']+)'/g)) assert.match(m[1], /^(three|three\/addons\/|\.\/)/, m[1]);
  assert.doesNotMatch(html + room, /https?:\/\/(?!natyazhnyye-potolki\.ru)[a-z0-9.-]+\.[a-z]{2,}\/[^"'\s]*\.(m?js|css)/i);
});

// ---------- Фото-режим (комментарий заказчика 02.12.2026: «реалистичное фото комнаты», 3D «тормозит при прокручивании») ----------

/** Размер webp по заголовку (VP8, VP8L, VP8X) — чтобы width/height в конфиге совпадали с файлом. */
function webpSize(buf) {
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP');
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  if (kind === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1];
  }
  if (kind === 'VP8X') return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  throw new Error(`неизвестный формат webp: ${kind}`);
}

test('фото шагов: файлы лежат в photos/, размер в конфиге совпадает с файлом, фактуры — мат, сатин, глянец', () => {
  const dir = new URL('./', import.meta.url);
  const files = new Set();
  for (const st of CONFIG.steps) {
    const { photo } = st;
    assert.ok(photo, `у шага ${st.id} нет фото`);
    const buf = readFileSync(new URL(photo.src, dir));
    assert.deepEqual(webpSize(buf), [photo.width, photo.height], photo.src);
    assert.ok(buf.length < 400 * 1024, `${photo.src}: тяжелее 400 КБ`);
    files.add(photo.src);
    for (const src of Object.values(photo.textures || {})) {
      webpSize(readFileSync(new URL(src, dir)));
      files.add(src);
    }
    // текст для фото не выдаёт фото фотобанка за наш объект
    assert.doesNotMatch(photo.text || st.text, /наш(ей|а) бригад|наш объект/, st.id);
  }
  assert.deepEqual(Object.keys(CONFIG.steps.find((st) => st.id === 'canvas').photo.textures).sort(), [...TEXTURES].sort());
  assert.ok(files.size >= 6, 'фото комнаты, монтажа, парящего потолка и трёх фактур');
});

test('photoFrame: фото закрывает рамку целиком, точка focus — в центре, у края фото — упирается в край', () => {
  const photo = { width: 1000, height: 500, focus: [50, 50], zoom: 1 };
  // рамка 400×400: «cover» по высоте → 800×400, центр фото в центре рамки
  assert.deepEqual(photoFrame({ w: 400, h: 400 }, photo), { left: -200, top: 0, width: 800, height: 400 });
  // focus у левого края — фото прижато к левому краю рамки, не уезжает вправо
  assert.equal(photoFrame({ w: 400, h: 400 }, { ...photo, focus: [0, 50] }).left, 0);
  assert.equal(photoFrame({ w: 400, h: 400 }, { ...photo, focus: [100, 50] }).left, -400);
  // zoom 2 — вдвое крупнее, focus в центре рамки
  const z = photoFrame({ w: 400, h: 400 }, { ...photo, focus: [25, 50], zoom: 2 });
  assert.deepEqual([z.width, z.height], [1600, 800]);
  near(z.left + z.width * 0.25, 200);
  near(z.top + z.height * 0.5, 200);
  for (const box of [{ w: 300, h: 900 }, { w: 1600, h: 300 }, { w: 887, h: 810 }]) {
    for (const st of CONFIG.steps) {
      const f = photoFrame(box, st.photo);
      assert.ok(f.left <= 1e-9 && f.top <= 1e-9, `${st.id}: щель слева или сверху`);
      assert.ok(f.left + f.width >= box.w - 1e-9 && f.top + f.height >= box.h - 1e-9, `${st.id}: щель справа или снизу`);
    }
  }
  // точка фото → проценты рамки; у края (ближе поля) — не видна
  const f = photoFrame({ w: 400, h: 400 }, photo);
  assert.deepEqual(photoPoint({ w: 400, h: 400 }, f, [50, 50]), { left: 50, top: 50, visible: true });
  assert.equal(photoPoint({ w: 400, h: 400 }, f, [10, 50]).visible, false);
});

/** Рамка фото, как в style.css: компьютер — справа от карточки шага; телефон — над карточкой, не ниже 38 % экрана. */
const photoBox = (w, h) => (w > 760 ? { w: w - (0.04 * w + Math.min(400, 0.34 * w) + 0.025 * w) - (0.02 * w + 30), h: 0.9 * h } : { w, h: 0.38 * h });

test('фото-режим: на каждом шаге точки в кадре — на компьютере и телефоне; узел разреза виден на своём шаге', () => {
  for (const [w, h] of [[1440, 900], [1280, 800], [1920, 1080], [390, 844], [360, 640]]) {
    const box = photoBox(w, h);
    for (const st of CONFIG.steps) {
      const f = photoFrame(box, st.photo);
      const { placed, rest } = photoHotspots(CONFIG, st);
      assert.equal(placed.length + rest.length, hotspotsForStep(CONFIG, st.id).length);
      const seen = placed.filter(({ spots }) => spots.some((pt) => photoPoint(box, f, pt).visible)).map(({ h: x }) => x.code);
      assert.ok(seen.length, `${w}×${h}, шаг ${st.id}: ни одной точки в кадре`);
      const host = sectionOfStep(st);
      if (host) assert.ok(seen.some((c) => CONFIG.hotspots.find((x) => x.code === c).host === host), `${w}×${h}, шаг ${st.id}: узел разреза вне кадра (${seen})`);
    }
  }
});
