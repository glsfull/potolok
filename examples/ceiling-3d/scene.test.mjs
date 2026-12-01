import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  validateConfig, scrollProgress, stepIndex, cameraAt, cameraTransform, hotspotsForStep,
  priceFor, priceLabel, fallbackReason, createTracker, GOALS, HOSTS,
} from './scene.mjs';
import { SECTIONS } from './sections.mjs';
import { DEFAULT_PRICING } from '../calculator/calculator.mjs';

const CONFIG = JSON.parse(readFileSync(new URL('./scene-config.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(CONFIG);

test('конфигурация сцены валидна и все priceCode есть в прайсе калькулятора', () => {
  assert.deepEqual(validateConfig(CONFIG, DEFAULT_PRICING), []);
});

test('сцена покрывает требования заказчика: MSD, багет, парящий профиль, ниша, светильники', () => {
  assert.equal(CONFIG.film, 'MSD');
  const ids = CONFIG.steps.map((s) => s.id);
  for (const id of ['canvas', 'baguette', 'floating', 'niche']) assert.ok(ids.includes(id), `нет шага ${id}`);
  const codes = CONFIG.hotspots.map((h) => h.code);
  for (const c of ['spot', 'chandelier', 'lightLine', 'track', 'baguette', 'floatingProfile', 'niche']) {
    assert.ok(codes.includes(c), `нет точки ${c}`);
  }
  // по клику на светильник показывается, какой это светильник: у каждого light — своё название
  const lights = CONFIG.hotspots.filter((h) => h.kind === 'light');
  assert.ok(lights.length >= 4);
  assert.equal(new Set(lights.map((h) => h.title)).size, lights.length);
  // у каждого узла есть SVG-разрез
  for (const host of HOSTS.filter((h) => h !== 'canvas')) assert.match(SECTIONS[host], /<path|<rect/);
  assert.match(SECTIONS.baguette, /ПВХ-багет/);
  assert.match(SECTIONS.floating, /алюминиевый профиль/);
  assert.match(SECTIONS.niche, /ниша/);
});

test('validateConfig ловит ошибки конфигурации', () => {
  assert.deepEqual(validateConfig(null), ['конфигурация должна быть объектом']);

  const film = clone();
  film.film = 'Pongs';
  assert.match(validateConfig(film).join('\n'), /MSD/);

  const dupStep = clone();
  dupStep.steps[1].id = dupStep.steps[0].id;
  assert.match(validateConfig(dupStep).join('\n'), /повтор id/);

  const cam = clone();
  cam.steps[0].camera.focus = [0, 0];
  assert.match(validateConfig(cam).join('\n'), /camera/);

  const pos = clone();
  pos.hotspots[0].copies = [[120, 10]];
  assert.match(validateConfig(pos).join('\n'), /вне 0–100/);

  const price = clone();
  price.hotspots[0].priceCode = 'items.noSuch';
  assert.match(validateConfig(price, DEFAULT_PRICING).join('\n'), /не найден в прайсе/);

  const url = clone();
  url.hotspots[0].url = 'https://example.com/x';
  assert.match(validateConfig(url).join('\n'), /url/);

  const step = clone();
  step.hotspots[0].steps = ['nope'];
  assert.match(validateConfig(step).join('\n'), /неизвестный шаг «nope»/);

  const empty = clone();
  empty.hotspots = empty.hotspots.filter((h) => !h.steps.includes('niche'));
  assert.match(validateConfig(empty).join('\n'), /шаг «niche»: нет ни одной точки/);

  const code = clone();
  code.hotspots[1].code = 'Bad-code';
  assert.match(validateConfig(code).join('\n'), /camelCase/);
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

test('cameraAt: пауза на ракурсе шага и плавный переход между шагами', () => {
  const steps = CONFIG.steps;
  const n = steps.length;
  // середина отрезка шага k — ровно его камера
  for (let k = 0; k < n; k += 1) {
    const cam = cameraAt(steps, (k + 0.5) / n);
    assert.equal(cam.rx, steps[k].camera.rx);
    assert.equal(cam.ry, steps[k].camera.ry);
    assert.equal(cam.zoom, steps[k].camera.zoom);
    assert.deepEqual(cam.focus, steps[k].camera.focus);
    assert.equal(cam.explode, steps[k].explode);
  }
  // в пределах «паузы» камера не двигается
  assert.deepEqual(cameraAt(steps, (0.5 + 0.1) / n), cameraAt(steps, 0.5 / n));
  // ровно на границе шагов — середина пути
  const mid = cameraAt(steps, 1 / n);
  assert.equal(mid.zoom, (steps[0].camera.zoom + steps[1].camera.zoom) / 2);
  // края прокрутки — первый и последний ракурс
  assert.equal(cameraAt(steps, 0).ry, steps[0].camera.ry);
  assert.equal(cameraAt(steps, 1).ry, steps[n - 1].camera.ry);
  // один шаг — без интерполяции
  assert.equal(cameraAt([steps[2]], 0.7).zoom, steps[2].camera.zoom);
});

test('cameraTransform строит CSS-трансформацию камеры', () => {
  assert.equal(
    cameraTransform({ rx: 12, ry: -18.333, zoom: 0, focus: [0, -30, 10] }),
    'translateZ(0px) rotateX(12deg) rotateY(-18.33deg) translate3d(0px, 30px, -10px)',
  );
});

test('hotspotsForStep: на шаге видны только его точки', () => {
  const niche = hotspotsForStep(CONFIG, 'niche').map((h) => h.code);
  assert.ok(niche.includes('niche'));
  assert.ok(!niche.includes('baguette'));
  assert.ok(hotspotsForStep(CONFIG, 'room').some((h) => h.code === 'chandelier'));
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
  assert.equal(priceFor(DEFAULT_PRICING, 'wall'), null);
  assert.equal(priceFor(null, 'canvas.matte'), null);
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
