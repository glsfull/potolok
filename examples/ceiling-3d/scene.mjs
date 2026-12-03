// Логика 3D-сцены «Потолок в разрезе» (np_ceiling3d, ТЗ 2.6.11) без привязки к движку отрисовки.
// Отрисовка — Three.js (app.mjs), а формат конфигурации, выбор шага по прокрутке, камера, привязка точек
// к поверхностям комнаты, проекция точек на экран и постер, цены и цели Метрики — здесь. Без зависимостей:
// модуль работает и в браузере, и в Node (тесты, будущий PHP-модуль повторяет те же формулы).
//
// Единицы: метры и градусы. Начало координат — центр пола; x — вправо (к окну), y — вверх, z — к зрителю.
// Задняя стена — z = −d/2, левая — x = −w/2, правая (с окном и нишей) — x = +w/2.

/** Поверхности комнаты: точка задаётся процентами left/top на поверхности (как в админке: «30 % слева, 40 % сверху»). */
export const SURFACES = ['canvas', 'slab', 'wallBack', 'wallLeft', 'wallRight'];
/** Узлы в разрезе: точка задаётся процентами left/top в рамке разреза узла (left — от стены в комнату, top — от плиты вниз). */
export const SECTIONS = ['baguette', 'floating', 'niche'];
export const HOSTS = [...SURFACES, ...SECTIONS];
/** Тип точки: свет, узел крепления полотна, закладная или обвод, материал полотна. */
export const KINDS = ['light', 'node', 'mount', 'material'];
export const KIND_LABELS = { light: 'Свет', node: 'Узел потолка', mount: 'Закладная и обвод', material: 'Полотно' };
export const GOALS = { engaged: 'ceiling3d_engaged', hotspot: 'ceiling3d_hotspot', fallback: 'ceiling3d_fallback' };
/** Соотношение сторон постеров шагов (2D-вариант и заставка до загрузки 3D). */
export const POSTER_ASPECT = 1.6;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(isNum);

/**
 * Рамки разрезов узлов: где проходит секущая плоскость и как проценты left/top переводятся в метры.
 * origin — угол «стена × плита» в плоскости разреза; u — направление «от стены в комнату», v — «вниз»;
 * size — ширина и высота рамки, м; cut — секущая плоскость: оставляем точки, где axis·sign ≤ at·sign.
 */
export function sectionFrame(room, host) {
  const { w, d, h } = room;
  switch (host) {
    case 'baguette': { // задняя стена, разрез поперёк стены у правого края дивана
      const at = 0.62;
      return { origin: [at, h, -d / 2], u: [0, 0, 1], v: [0, -1, 0], size: [0.2, 0.12], cut: { axis: 'x', at, keep: -1 } };
    }
    case 'floating': { // левая стена (перегородка из ГКЛ), разрез перед кондиционером
      const at = 0.2;
      return { origin: [-w / 2, h, at], u: [1, 0, 0], v: [0, -1, 0], size: [0.2, 0.12], cut: { axis: 'z', at, keep: -1 } };
    }
    case 'niche': { // правая стена с окном, разрез у правой шторы
      const at = 1.4;
      return { origin: [w / 2, h, at], u: [-1, 0, 0], v: [0, -1, 0], size: [0.4, 0.24], cut: { axis: 'z', at, keep: -1 } };
    }
    default: return null;
  }
}

/**
 * Точка на поверхности или в разрезе → координаты в метрах.
 * left/top — проценты 0–100, explode — на сколько опущено полотно (точки полотна опускаются вместе с ним).
 */
export function hostPoint(room, host, left, top, explode = 0) {
  const { w, d, h, gap, niche } = room;
  const L = left / 100;
  const T = top / 100;
  const off = 0.012; // точка чуть перед поверхностью, чтобы не «тонуть» в ней
  switch (host) {
    case 'canvas': return [-w / 2 + (w - niche) * L, h - gap - explode - off, -d / 2 + d * T];
    case 'slab': return [-w / 2 + w * L, h - off, -d / 2 + d * T];
    case 'wallBack': return [-w / 2 + w * L, h * (1 - T), -d / 2 + off];
    case 'wallLeft': return [-w / 2 + off, h * (1 - T), d / 2 - d * L];
    case 'wallRight': return [w / 2 - off, h * (1 - T), -d / 2 + d * L];
    default: {
      const f = sectionFrame(room, host);
      if (!f) throw new RangeError(`неизвестная поверхность: ${host}`);
      const a = f.size[0] * L;
      const b = f.size[1] * T;
      return f.origin.map((o, k) => o + f.u[k] * a + f.v[k] * b);
    }
  }
}

/** Все положения точки (основное + копии) в метрах. */
export function hotspotPoints(room, h, explode = 0) {
  return [[h.left, h.top], ...(h.copies || [])].map(([l, t]) => hostPoint(room, h.host, l, t, explode));
}

/** Узел в разрезе, который показывает шаг (по highlight), или null. */
export function sectionOfStep(step) {
  return (step.highlight || []).find((g) => SECTIONS.includes(g)) || null;
}

/** Фактуры полотна (кнопки «Мат / Сатин / Глянец»): в фото-режиме у шага «Полотно» — пример каждой на фото. */
export const TEXTURES = ['matte', 'satin', 'glossy'];
const PHOTO_SRC = /^photos\/[a-z0-9-]+\.webp$/;

/**
 * Фото-режим (по умолчанию, комментарий заказчика 02.12.2026: «нужно реалистичное фото комнаты, чтобы пользователь
 * думал, что это фото квартиры или дома», а 3D «немного тормозит при прокручивании»). У шага — блок photo:
 * src, width, height — файл в photos/ и его размер в пикселях; alt; focus — точка фото (проценты), которая
 * встаёт в центр кадра; zoom — приближение 1–2 (1 — кадр целиком по «cover»); spots — где на фото точки шага:
 * { code: [[left, top], …] } в процентах фото; text — текст шага для фото (если отличается от 3D);
 * textures — фото-примеры фактур { matte, satin, glossy } (кнопки фактур на шаге). Точки шага без места на фото
 * показываются списком в карточке шага.
 */
function validatePhoto(step, at, hotspots, err) {
  const p = step.photo;
  if (!p || typeof p !== 'object') { err(`${at}: нужен объект`); return; }
  if (typeof p.src !== 'string' || !PHOTO_SRC.test(p.src)) err(`${at}.src — файл photos/<имя>.webp`);
  if (!Number.isInteger(p.width) || !Number.isInteger(p.height) || p.width < 600 || p.height < 400) err(`${at}: width и height — размер фото в пикселях, не меньше 600×400`);
  if (typeof p.alt !== 'string' || p.alt.length < 10) err(`${at}.alt — описание фото для незрячих`);
  const [fx, fy] = Array.isArray(p.focus) ? p.focus : [];
  if (![fx, fy].every((v) => isNum(v) && v >= 0 && v <= 100)) err(`${at}.focus — [left, top] в процентах фото`);
  if (!isNum(p.zoom) || p.zoom < 1 || p.zoom > 2) err(`${at}.zoom — число 1–2`);
  if (p.text !== undefined && (typeof p.text !== 'string' || p.text.length < 40)) err(`${at}.text — текст шага для фото`);
  if (p.textures !== undefined) {
    const keys = p.textures && typeof p.textures === 'object' ? Object.keys(p.textures) : [];
    if (keys.sort().join() !== [...TEXTURES].sort().join()) err(`${at}.textures — фото для ${TEXTURES.join(', ')}`);
    for (const k of keys) if (typeof p.textures[k] !== 'string' || !PHOTO_SRC.test(p.textures[k])) err(`${at}.textures.${k} — файл photos/<имя>.webp`);
  }
  const spots = p.spots && typeof p.spots === 'object' ? p.spots : null;
  if (!spots) { err(`${at}.spots — объект { code: [[left, top], …] }`); return; }
  for (const [code, list] of Object.entries(spots)) {
    const h = hotspots.find((x) => x.code === code);
    if (!h) err(`${at}.spots: неизвестная точка «${code}»`);
    else if (!(h.steps || []).includes(step.id)) err(`${at}.spots: точка «${code}» не показывается на шаге «${step.id}»`);
    if (!Array.isArray(list) || !list.length) { err(`${at}.spots.${code} — список [[left, top], …]`); continue; }
    for (const pt of list) {
      const [l, t] = Array.isArray(pt) ? pt : [];
      if (![l, t].every((v) => isNum(v) && v >= 0 && v <= 100)) err(`${at}.spots.${code}: позиция вне 0–100 %`);
    }
  }
  if (!Object.keys(spots).length) err(`${at}.spots: на фото шага нужна хотя бы одна точка`);
}

/**
 * Где лежит фото шага в рамке box ({ w, h }, px): «cover» × zoom, точка focus фото — в центре рамки, насколько
 * позволяет край фото (фото всегда закрывает рамку целиком). Возвращает { left, top, width, height } в px.
 */
export function photoFrame(box, photo) {
  const s = Math.max(box.w / photo.width, box.h / photo.height) * (photo.zoom || 1);
  const width = photo.width * s;
  const height = photo.height * s;
  const [fx, fy] = photo.focus || [50, 50];
  const fit = (want, room) => Math.min(0, Math.max(room, want));
  return {
    left: fit(box.w / 2 - (width * fx) / 100, box.w - width),
    top: fit(box.h / 2 - (height * fy) / 100, box.h - height),
    width,
    height,
  };
}

/** Точка фото (проценты фото) → проценты рамки; visible — точка в рамке с полем margin px (кружок не режется краем). */
export function photoPoint(box, frame, [l, t], margin = 24) {
  const x = frame.left + (frame.width * l) / 100;
  const y = frame.top + (frame.height * t) / 100;
  const visible = x >= margin && x <= box.w - margin && y >= margin && y <= box.h - margin;
  return { left: (x / box.w) * 100, top: (y / box.h) * 100, visible };
}

/** Точки шага на фото: [{ h, spots: [[l, t], …] }] и без места на фото — rest (показываются списком в карточке). */
export function photoHotspots(cfg, step) {
  const spots = (step.photo && step.photo.spots) || {};
  const all = hotspotsForStep(cfg, step.id);
  return {
    placed: all.filter((h) => spots[h.code]).map((h) => ({ h, spots: spots[h.code] })),
    rest: all.filter((h) => !spots[h.code]),
  };
}

/** Проверяет конфигурацию сцены (формат ответа np_ceiling3d). Возвращает список ошибок, пустой — если всё верно. */
export function validateConfig(cfg, pricing) {
  const errors = [];
  const err = (m) => errors.push(m);
  if (!cfg || typeof cfg !== 'object') return ['конфигурация должна быть объектом'];
  if (cfg.version !== 2) err(`неизвестная версия формата: ${cfg.version} (нужна 2: метры и градусы)`);
  if (cfg.film !== 'MSD') err(`плёнка должна быть MSD (решение заказчика), указано: ${cfg.film}`);
  const room = cfg.room || {};
  for (const k of ['w', 'd', 'h', 'gap', 'niche']) if (!isNum(room[k]) || room[k] <= 0) err(`room.${k}: нужно положительное число, м`);
  if (isNum(room.w) && (room.w < 2 || room.w > 12)) err('room.w: ширина комнаты 2–12 м');
  if (isNum(room.d) && (room.d < 2 || room.d > 12)) err('room.d: глубина комнаты 2–12 м');
  if (isNum(room.h) && (room.h < 2.2 || room.h > 4.5)) err('room.h: высота 2,2–4,5 м');
  if (isNum(room.gap) && room.gap > 0.3) err('room.gap: зазор от плиты до полотна — не больше 0,3 м');
  if (isNum(room.niche) && room.niche > 0.4) err('room.niche: ниша — не шире 0,4 м');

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
    if (![c.rx, c.ry, c.dist, c.fov].every(isNum) || !isVec3(c.focus)) {
      err(`${at}: camera должна содержать числа rx, ry, dist, fov и focus [x, y, z]`);
    } else {
      if (c.rx < -89 || c.rx > 89) err(`${at}: camera.rx — от −89° до 89°`);
      if (c.dist <= 0 || c.dist > 15) err(`${at}: camera.dist — от 0 до 15 м`);
      if (c.fov < 15 || c.fov > 100) err(`${at}: camera.fov — от 15° до 100°`);
    }
    if (!isNum(s.explode) || s.explode < 0 || s.explode > 1.5) err(`${at}: explode — число 0–1,5 м`);
    if (s.highlight && s.highlight.filter((g) => SECTIONS.includes(g)).length > 1) err(`${at}: в шаге не больше одного разреза узла`);
  });

  const hotspots = Array.isArray(cfg.hotspots) ? cfg.hotspots : [];
  const codes = new Set();
  hotspots.forEach((h, i) => {
    const at = `hotspots[${i}]${h && h.code ? ` (${h.code})` : ''}`;
    if (!h.code || !/^[a-z][A-Za-z0-9]*$/.test(h.code) || h.code.length > 32) err(`${at}: code — латиница в camelCase, до 32 символов`);
    else if (codes.has(h.code)) err(`${at}: повтор code`);
    else codes.add(h.code);
    if (!KINDS.includes(h.kind)) err(`${at}: kind должен быть одним из ${KINDS.join(', ')}`);
    if (!HOSTS.includes(h.host)) err(`${at}: host должен быть одним из ${HOSTS.join(', ')}`);
    const positions = [[h.left, h.top], ...(Array.isArray(h.copies) ? h.copies : [])];
    if (h.copies !== undefined && !Array.isArray(h.copies)) err(`${at}: copies — массив [[left, top], …]`);
    positions.forEach((p, j) => {
      const [l, t] = Array.isArray(p) ? p : [];
      if (!isNum(l) || !isNum(t) || l < 0 || l > 100 || t < 0 || t > 100) err(`${at}: позиция ${j} вне 0–100 %`);
    });
    if (!h.title || !h.text) err(`${at}: нужны title и text карточки`);
    if (!Array.isArray(h.steps) || h.steps.length === 0) err(`${at}: не указаны шаги, на которых видна точка`);
    else for (const s of h.steps) if (!stepIds.has(s)) err(`${at}: неизвестный шаг «${s}»`);
    if (SECTIONS.includes(h.host) && Array.isArray(h.steps)) {
      for (const s of h.steps) {
        const st = steps.find((x) => x.id === s);
        if (st && sectionOfStep(st) !== h.host) err(`${at}: точка разреза «${h.host}» видна только на шаге с этим разрезом, а не на «${s}»`);
      }
    }
    if (typeof h.url !== 'string' || !h.url.startsWith('/') || !h.url.endsWith('/')) err(`${at}: url — относительный ЧПУ-путь со слешем на конце`);
    if (h.priceCode !== null && typeof h.priceCode !== 'string') err(`${at}: priceCode — код прайса или null («цена после замера»)`);
    else if (pricing && h.priceCode !== null && !priceFor(pricing, h.priceCode)) err(`${at}: priceCode «${h.priceCode}» не найден в прайсе калькулятора`);
  });
  const withPhoto = steps.filter((s) => s.photo !== undefined);
  if (withPhoto.length && withPhoto.length !== steps.length) err('фото нужно всем шагам или ни одному (фото-режим показывает все шаги)');
  steps.forEach((s, i) => { if (s.photo !== undefined) validatePhoto(s, `steps[${i}].photo`, hotspots, err); });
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

/** Кратчайший поворот: 170° → −170° идёт через 180°, а не через 0°. */
const lerpAngle = (a, b, t) => a + ((((b - a) % 360) + 540) % 360 - 180) * t;

/** Ракурс шага «в покое» (середина его отрезка прокрутки) — по нему же рисуются постеры 2D-варианта. */
export function stepCamera(step) {
  const host = sectionOfStep(step);
  return { ...step.camera, focus: [...step.camera.focus], explode: step.explode ?? 0, cut: { host, strength: host ? 1 : 0 } };
}

/**
 * Камера для прогресса: в середине отрезка шага камера стоит на его ракурсе («пауза»),
 * между серединами соседних шагов — плавный перелёт (smoothstep), чтобы текст успевали прочитать.
 * Возвращает ракурс, explode и разрез: { host, strength } — strength 1, когда плоскость разреза на месте.
 */
export function cameraAt(steps, progress, hold = 0.35) {
  const n = steps.length;
  if (n === 1) return stepCamera(steps[0]);
  const pos = clamp(clamp(progress, 0, 1) * n - 0.5, 0, n - 1);
  const i = Math.min(Math.floor(pos), n - 2);
  const f = pos - i;
  const half = hold / 2;
  const t = smoothstep(clamp((f - half) / (1 - hold), 0, 1));
  const a = steps[i];
  const b = steps[i + 1];
  const lerp = (x, y) => x * (1 - t) + y * t; // точно x при t = 0 и точно y при t = 1
  const ha = sectionOfStep(a);
  const hb = sectionOfStep(b);
  let cut = { host: null, strength: 0 };
  if (ha && ha === hb) cut = { host: ha, strength: 1 };
  else if (ha && (!hb || t < 0.5)) cut = { host: ha, strength: 1 - t };
  else if (hb) cut = { host: hb, strength: t };
  return {
    rx: lerp(a.camera.rx, b.camera.rx),
    ry: lerpAngle(a.camera.ry, b.camera.ry, t),
    dist: lerp(a.camera.dist, b.camera.dist),
    fov: lerp(a.camera.fov, b.camera.fov),
    focus: a.camera.focus.map((v, k) => lerp(v, b.camera.focus[k])),
    explode: lerp(a.explode, b.explode),
    cut,
  };
}

/**
 * Положение камеры по ракурсу: камера смотрит на focus с расстояния dist;
 * ry — поворот вокруг вертикали (0 — со стороны зрителя, +90 — справа), rx — наклон (+ — смотрим вверх).
 */
export function cameraPose(cam) {
  const rx = (cam.rx * Math.PI) / 180;
  const ry = (cam.ry * Math.PI) / 180;
  const [fx, fy, fz] = cam.focus;
  return {
    position: [fx + cam.dist * Math.sin(ry) * Math.cos(rx), fy - cam.dist * Math.sin(rx), fz + cam.dist * Math.cos(ry) * Math.cos(rx)],
    target: [fx, fy, fz],
  };
}

/**
 * Вертикальный угол обзора под форму экрана: на узком (телефон) экране угол растёт, чтобы по горизонтали
 * влезало столько же, сколько на экране 16:10, но не больше maxFov (иначе сильные искажения).
 */
export function fitFov(fov, aspect, baseAspect = POSTER_ASPECT, maxFov = 82) {
  if (aspect >= baseAspect) return fov;
  const half = Math.atan(Math.tan((fov * Math.PI) / 360) * (baseAspect / aspect));
  return Math.min(maxFov, (half * 360) / Math.PI);
}

const sub = (a, b) => a.map((v, k) => v - b[k]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

/**
 * Проекция точки на экран — та же, что у PerspectiveCamera.lookAt() в Three.js (up = +y).
 * view: { fov — вертикальный угол, °; aspect; shiftX, shiftY — сдвиг центра кадра в долях экрана
 * (setViewOffset), near }. Возвращает { left, top } в процентах экрана и visible (точка перед камерой и в кадре).
 */
export function projectPoint(pose, view, p) {
  const f = norm(sub(pose.target, pose.position));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const v = sub(p, pose.position);
  const z = dot(v, f);
  const k = Math.tan((view.fov * Math.PI) / 360);
  if (z <= (view.near ?? 0.01)) return { left: 0, top: 0, depth: z, visible: false };
  const x = dot(v, r) / (z * k * view.aspect);
  const y = dot(v, u) / (z * k);
  const left = ((x + 1) / 2 + (view.shiftX || 0)) * 100;
  const top = ((1 - y) / 2 + (view.shiftY || 0)) * 100;
  return { left, top, depth: z, visible: left >= 0 && left <= 100 && top >= 0 && top <= 100 };
}

/** Точки, которые видны и кликабельны на шаге. */
export function hotspotsForStep(cfg, stepId) {
  return cfg.hotspots.filter((h) => h.steps.includes(stepId));
}

const UNITS = { M: '₽/пог. м', M2: '₽/м²' };

/**
 * Цена для карточки точки из прайса калькулятора (oc_np_calc_price) по коду вида «items.spotLight»,
 * «canvas.matte», «profile.floating», «insert.white», «install.pvc», «wall.drywall».
 * Для полотна — минимальная ступень («от»).
 */
export function priceFor(pricing, code) {
  if (typeof code !== 'string' || !pricing) return null;
  const [group, key] = code.split('.');
  const entry = pricing[group] && Object.hasOwn(pricing[group], key) ? pricing[group][key] : null;
  if (!entry) return null;
  if (group === 'canvas') return { value: Math.min(...entry.tiers), unit: '₽/м²', from: true, title: entry.title };
  if (group === 'install') return { value: entry.pricePerM2, unit: '₽/м²', from: false, title: entry.title };
  if (group === 'profile' || group === 'insert' || group === 'wall') {
    return entry.pricePerM > 0 ? { value: entry.pricePerM, unit: '₽/пог. м', from: false, title: entry.title } : null;
  }
  if (group === 'items') {
    const suffix = key.endsWith('M2') ? 'M2' : key.endsWith('M') ? 'M' : null;
    return { value: entry.price, unit: suffix ? UNITS[suffix] : '₽/шт.', from: false, title: entry.title };
  }
  return null;
}

/** Строка цены для карточки: «монтаж — 520 ₽/шт.», «монтаж — 1 600 ₽/пог. м», «от 319 ₽/м²»; без кода — «после замера». */
export function priceLabel(pricing, code) {
  if (code === null) return 'цена — после бесплатного замера';
  const p = priceFor(pricing, code);
  if (!p) return '';
  const v = p.value.toLocaleString('ru-RU').replace(/\s/g, ' ');
  return p.from ? `от ${v} ${p.unit}` : `монтаж — ${v} ${p.unit}`;
}

/**
 * Нужен ли 2D-вариант вместо 3D и почему (параметр цели ceiling3d_fallback).
 * env: { reducedMotion, supports3d (есть WebGL), deviceMemory, forced2d, loadError }.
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
