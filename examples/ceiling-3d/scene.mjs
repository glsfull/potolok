// Логика 3D-сцены «Потолок в разрезе» (np_ceiling3d, ТЗ 2.6.11) без привязки к движку отрисовки.
// Прототип рисует сцену CSS 3D-трансформациями, продакшен — Three.js; формат конфигурации,
// выбор шага по прокрутке, камера, точки, цены и цели Метрики — общие. Без зависимостей.

export const HOSTS = ['canvas', 'baguette', 'floating', 'niche'];
export const KINDS = ['light', 'node'];
export const GOALS = { engaged: 'ceiling3d_engaged', hotspot: 'ceiling3d_hotspot', fallback: 'ceiling3d_fallback' };

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Проверяет конфигурацию сцены (формат ответа np_ceiling3d). Возвращает список ошибок, пустой — если всё верно. */
export function validateConfig(cfg, pricing) {
  const errors = [];
  const err = (m) => errors.push(m);
  if (!cfg || typeof cfg !== 'object') return ['конфигурация должна быть объектом'];
  if (cfg.version !== 1) err(`неизвестная версия формата: ${cfg.version}`);
  if (cfg.film !== 'MSD') err(`плёнка должна быть MSD (решение заказчика), указано: ${cfg.film}`);
  const room = cfg.room || {};
  for (const k of ['w', 'd', 'h', 'gap', 'niche']) if (!isNum(room[k]) || room[k] <= 0) err(`room.${k}: нужно положительное число`);

  const steps = Array.isArray(cfg.steps) ? cfg.steps : [];
  if (steps.length < 2) err('нужно минимум 2 шага прокрутки');
  const stepIds = new Set();
  steps.forEach((s, i) => {
    const at = `steps[${i}]`;
    if (!s.id || typeof s.id !== 'string') err(`${at}: нет id`);
    else if (stepIds.has(s.id)) err(`${at}: повтор id «${s.id}»`);
    else stepIds.add(s.id);
    if (!s.title || !s.text) err(`${at}: нужны title и text (тексты шагов индексируются, 2.6.11 «SEO»)`);
    const c = s.camera || {};
    if (![c.rx, c.ry, c.zoom].every(isNum) || !Array.isArray(c.focus) || c.focus.length !== 3 || !c.focus.every(isNum)) {
      err(`${at}: camera должна содержать числа rx, ry, zoom и focus [x, y, z]`);
    }
    if (!isNum(s.explode) || s.explode < 0) err(`${at}: explode — неотрицательное число`);
  });

  const hotspots = Array.isArray(cfg.hotspots) ? cfg.hotspots : [];
  const codes = new Set();
  hotspots.forEach((h, i) => {
    const at = `hotspots[${i}]${h && h.code ? ` (${h.code})` : ''}`;
    if (!h.code || !/^[a-z][A-Za-z0-9]*$/.test(h.code)) err(`${at}: code — латиница в camelCase`);
    else if (codes.has(h.code)) err(`${at}: повтор code`);
    else codes.add(h.code);
    if (!KINDS.includes(h.kind)) err(`${at}: kind должен быть одним из ${KINDS.join(', ')}`);
    if (!HOSTS.includes(h.host)) err(`${at}: host должен быть одним из ${HOSTS.join(', ')}`);
    const positions = [[h.left, h.top], ...(h.copies || [])];
    positions.forEach(([l, t], j) => {
      if (!isNum(l) || !isNum(t) || l < 0 || l > 100 || t < 0 || t > 100) err(`${at}: позиция ${j} вне 0–100 %`);
    });
    if (!h.title || !h.text) err(`${at}: нужны title и text карточки`);
    if (!Array.isArray(h.steps) || h.steps.length === 0) err(`${at}: не указаны шаги, на которых видна точка`);
    else for (const s of h.steps) if (!stepIds.has(s)) err(`${at}: неизвестный шаг «${s}»`);
    if (typeof h.url !== 'string' || !h.url.startsWith('/') || !h.url.endsWith('/')) err(`${at}: url — относительный ЧПУ-путь со слешем на конце`);
    if (pricing && !priceFor(pricing, h.priceCode)) err(`${at}: priceCode «${h.priceCode}» не найден в прайсе калькулятора`);
  });
  for (const s of steps) {
    if (s.id && !hotspots.some((h) => (h.steps || []).includes(s.id))) err(`шаг «${s.id}»: нет ни одной точки`);
    for (const g of s.highlight || []) {
      if (g !== 'lights' && !HOSTS.includes(g)) err(`шаг «${s.id}»: неизвестный узел подсветки «${g}»`);
    }
  }
  return errors;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smoothstep = (t) => t * t * (3 - 2 * t);

/**
 * Прогресс прокрутки закреплённой секции, 0…1.
 * top — координата верха секции относительно окна (getBoundingClientRect().top),
 * height — высота секции, viewport — высота окна.
 */
export function scrollProgress(top, height, viewport) {
  const run = height - viewport;
  if (run <= 0) return top <= 0 ? 1 : 0;
  return clamp(-top / run, 0, 1);
}

/** Индекс активного шага: прокрутка делится на равные отрезки по числу шагов. */
export function stepIndex(progress, count) {
  if (count <= 0) throw new RangeError('count должен быть > 0');
  return clamp(Math.floor(clamp(progress, 0, 1) * count), 0, count - 1);
}

/**
 * Камера для прогресса: в середине отрезка шага камера стоит на его ракурсе («пауза»),
 * между серединами соседних шагов — плавный переход (smoothstep), чтобы текст успевали прочитать.
 */
export function cameraAt(steps, progress, hold = 0.35) {
  const n = steps.length;
  const pos = clamp(clamp(progress, 0, 1) * n - 0.5, 0, n - 1);
  const i = Math.min(Math.floor(pos), n - 2);
  if (n === 1) return { ...steps[0].camera, focus: [...steps[0].camera.focus], explode: steps[0].explode };
  const f = pos - i;
  const half = hold / 2;
  const t = smoothstep(clamp((f - half) / (1 - hold), 0, 1));
  const a = steps[i];
  const b = steps[i + 1];
  const lerp = (x, y) => x + (y - x) * t;
  return {
    rx: lerp(a.camera.rx, b.camera.rx),
    ry: lerp(a.camera.ry, b.camera.ry),
    zoom: lerp(a.camera.zoom, b.camera.zoom),
    focus: a.camera.focus.map((v, k) => lerp(v, b.camera.focus[k])),
    explode: lerp(a.explode, b.explode),
  };
}

/** CSS-трансформация «мира» для камеры (в Three.js то же значение задаёт положение PerspectiveCamera). */
export function cameraTransform(cam) {
  const [x, y, z] = cam.focus;
  const r = (v) => Math.round(v * 100) / 100;
  return `translateZ(${r(cam.zoom)}px) rotateX(${r(cam.rx)}deg) rotateY(${r(cam.ry)}deg) translate3d(${r(-x)}px, ${r(-y)}px, ${r(-z)}px)`;
}

/** Точки, которые видны и кликабельны на шаге. */
export function hotspotsForStep(cfg, stepId) {
  return cfg.hotspots.filter((h) => h.steps.includes(stepId));
}

const UNITS = { M: '₽/пог. м', M2: '₽/м²' };

/**
 * Цена для карточки точки из прайса калькулятора (oc_np_calc_price) по коду вида «items.spotLight»,
 * «canvas.matte», «profile.floating», «insert.white». Для полотна — минимальная ступень («от»).
 */
export function priceFor(pricing, code) {
  if (typeof code !== 'string' || !pricing) return null;
  const [group, key] = code.split('.');
  const entry = pricing[group] && pricing[group][key];
  if (!entry) return null;
  if (group === 'canvas') return { value: Math.min(...entry.tiers), unit: '₽/м²', from: true, title: entry.title };
  if (group === 'profile' || group === 'insert') return { value: entry.pricePerM, unit: '₽/пог. м', from: false, title: entry.title };
  if (group === 'items') {
    const suffix = key.endsWith('M2') ? 'M2' : key.endsWith('M') ? 'M' : null;
    return { value: entry.price, unit: suffix ? UNITS[suffix] : '₽/шт.', from: false, title: entry.title };
  }
  return null;
}

/** Строка цены для карточки: «монтаж — 520 ₽/шт.», «монтаж — 1 600 ₽/пог. м», «от 337 ₽/м²». */
export function priceLabel(pricing, code) {
  const p = priceFor(pricing, code);
  if (!p) return '';
  const v = p.value.toLocaleString('ru-RU').replace(/ /g, ' ');
  return p.from ? `от ${v} ${p.unit}` : `монтаж — ${v} ${p.unit}`;
}

/**
 * Нужен ли 2D-вариант вместо 3D и почему (параметр цели ceiling3d_fallback).
 * env: { reducedMotion, supports3d, deviceMemory, forced2d, loadError }.
 */
export function fallbackReason(env = {}) {
  if (env.forced2d) return 'forced';
  if (env.loadError) return 'load-error';
  if (env.supports3d === false) return 'no-3d';
  if (env.reducedMotion) return 'reduced-motion';
  if (isNum(env.deviceMemory) && env.deviceMemory < 2) return 'low-memory';
  return null;
}

/**
 * Цели Метрики (2.6.11 «Аналитика»). send(goal, params) вызывается:
 * ceiling3d_engaged — один раз, когда пользователь дошёл до последнего шага или кликнул точку;
 * ceiling3d_hotspot — на каждый клик по точке (параметр code);
 * ceiling3d_fallback — один раз при показе 2D-варианта (параметр reason).
 */
export function createTracker(send) {
  let engaged = false;
  let fallback = false;
  const engage = (via) => {
    if (engaged) return;
    engaged = true;
    send(GOALS.engaged, { via });
  };
  return {
    step(index, count) { if (index >= count - 1) engage('last-step'); },
    hotspot(code) { send(GOALS.hotspot, { code }); engage('hotspot'); },
    fallback(reason) { if (!fallback) { fallback = true; send(GOALS.fallback, { reason }); } },
  };
}
