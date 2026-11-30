// Слой отображения прототипа np_ceiling3d: CSS 3D-комната + 2D-вариант. Логика — в scene.mjs,
// цены — из калькулятора (те же коды, что в oc_np_calc_price). Без зависимостей и сборки.
import {
  validateConfig, scrollProgress, stepIndex, cameraAt, cameraTransform, hotspotsForStep,
  priceLabel, fallbackReason, createTracker,
} from './scene.mjs';
import { SECTIONS, SECTION_VIEWBOX } from './sections.mjs';
import { DEFAULT_PRICING } from '../calculator/calculator.mjs';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, attrs = {}) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

// Цели Метрики: в продакшене ym(COUNTER, 'reachGoal', goal, params); в прототипе — ещё и журнал для тестов.
window.__ceiling3dEvents = [];
const tracker = createTracker((goal, params) => {
  window.__ceiling3dEvents.push({ goal, params });
  if (typeof window.ym === 'function') window.ym(window.YM_COUNTER, 'reachGoal', goal, params);
});

const cfg = await (await fetch(new URL('./scene-config.json', import.meta.url))).json();
const errors = validateConfig(cfg, DEFAULT_PRICING);
if (errors.length) {
  document.body.insertAdjacentHTML('afterbegin', `<pre role="alert">Ошибки конфигурации:\n${errors.join('\n')}</pre>`);
  throw new Error(errors.join('; '));
}

const params = new URLSearchParams(location.search);
const reason = params.get('mode') === '3d' ? null : fallbackReason({
  forced2d: params.get('mode') === '2d',
  supports3d: CSS.supports('transform-style', 'preserve-3d'),
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  deviceMemory: navigator.deviceMemory,
});
const is2d = reason !== null;
document.documentElement.classList.toggle('is-2d', is2d);
if (is2d) tracker.fallback(reason);

const { w: W, d: D, h: H, gap: GAP, niche: N } = cfg.room;
const allHotspotButtons = [];
let lastFocused = null;

// ---------- Точки ----------
function hotspotButtons(h) {
  const positions = [[h.left, h.top], ...(h.copies || [])];
  return positions.map(([left, top]) => {
    const b = el('button', `hs hs--${h.kind} hs--${h.code}`, { type: 'button', 'aria-label': h.title, 'data-code': h.code });
    b.style.left = `${left}%`;
    b.style.top = `${top}%`;
    if (h.kind === 'light' && h.host === 'canvas') b.append(el('span', `fx fx-${h.code}`));
    b.append(el('span', 'ring'));
    b.addEventListener('click', () => openCard(h, b));
    allHotspotButtons.push(b);
    return b;
  });
}

function hostHotspots(host, node) {
  for (const h of cfg.hotspots.filter((x) => x.host === host)) node.append(...hotspotButtons(h));
  return node;
}

function panel(host) {
  const p = el('div', `panel panel--${host}`, { 'data-host': host });
  p.innerHTML = `<svg viewBox="${SECTION_VIEWBOX}" role="img" aria-label="Разрез узла">${SECTIONS[host]}</svg>`;
  return hostHotspots(host, p);
}

function canvasFace(cls) {
  const c = el('div', cls, { 'data-host': 'canvas' });
  c.append(Object.assign(el('span', 'msd-label'), { textContent: cfg.film }));
  return hostHotspots('canvas', c);
}

function setActiveHotspots(stepId) {
  const visible = new Set(hotspotsForStep(cfg, stepId).map((h) => h.code));
  for (const b of allHotspotButtons) {
    // В 2D у каждого шага своя иллюстрация: точка активна, если она есть на этом шаге.
    const stepOf = b.closest('[data-step]');
    const on = stepOf ? hotspotsForStep(cfg, stepOf.dataset.step).some((h) => h.code === b.dataset.code) : visible.has(b.dataset.code);
    b.classList.toggle('is-off', !on);
    b.tabIndex = on ? 0 : -1;
    b.setAttribute('aria-hidden', on ? 'false' : 'true');
  }
}

// ---------- Карточка ----------
function openCard(h, from) {
  lastFocused = from;
  $('cardKind').textContent = h.kind === 'light' ? 'Светильник' : 'Узел потолка';
  $('cardTitle').textContent = h.title;
  $('cardText').textContent = h.text;
  $('cardPrice').textContent = priceLabel(DEFAULT_PRICING, h.priceCode);
  $('cardMore').href = h.url;
  $('cardCalc').href = `/kalkulyator/?node=${encodeURIComponent(h.code)}`;
  $('card').hidden = false;
  $('card').dataset.code = h.code;
  $('cardClose').focus({ preventScroll: true });
  tracker.hotspot(h.code);
}
function closeCard() {
  $('card').hidden = true;
  if (lastFocused) lastFocused.focus({ preventScroll: true });
}
$('cardClose').addEventListener('click', closeCard);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('card').hidden) closeCard(); });

// ---------- Тексты шагов ----------
const stepsBox = $('steps');
const stepNodes = cfg.steps.map((s, i) => {
  const art = el('article', 'step', { 'data-step': s.id, id: `step-${s.id}` });
  const last = i === cfg.steps.length - 1;
  art.innerHTML = `<div class="step__card">
      <p class="step__no">${i + 1} / ${cfg.steps.length}</p>
      <h2></h2><p></p>
      ${last ? '<div class="step__cta"><a class="btn" href="/kalkulyator/">Рассчитать мой потолок</a><a class="btn btn--ghost" href="#zamer">Вызвать замерщика</a></div>' : ''}
    </div><div class="step__flat"></div>`;
  art.querySelector('h2').textContent = s.title;
  art.querySelector('.step__card > p:not(.step__no)').textContent = s.text;
  stepsBox.append(art);
  return art;
});
const dots = cfg.steps.map((s) => {
  const li = el('li', '', { title: s.title });
  $('dots').append(li);
  return li;
});

// ---------- Фактуры ----------
function setTexture(t) {
  for (const b of $('textures').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.texture === t));
  for (const c of document.querySelectorAll('.f-canvas, .flat-canvas')) {
    c.classList.remove('t-matte', 't-satin', 't-glossy');
    c.classList.add(`t-${t}`);
  }
  $('texturePrice').textContent = `${cfg.film}, ${priceLabel(DEFAULT_PRICING, `canvas.${t}`)}`;
}
$('textures').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTexture(b.dataset.texture); });

if (is2d) {
  // ---------- 2D-вариант: те же шаги как статичные иллюстрации с теми же точками ----------
  cfg.steps.forEach((s, i) => {
    const host = ['baguette', 'floating', 'niche'].find((x) => s.highlight.includes(x));
    stepNodes[i].querySelector('.step__flat').append(host ? panel(host) : canvasFace('flat-canvas f-canvas'));
    stepNodes[i].classList.add('is-active');
  });
  setActiveHotspots(null);
  setTexture('matte');
} else {
  // ---------- 3D-вариант ----------
  const world = $('world');
  const face = (cls, w, h, transform) => {
    const f = el('div', `face ${cls}`);
    Object.assign(f.style, { width: `${w}px`, height: `${h}px`, marginLeft: `${-w / 2}px`, marginTop: `${-h / 2}px`, transform });
    world.append(f);
    return f;
  };
  face('f-floor', W, D, `translateY(${H / 2}px) rotateX(90deg)`);
  face('f-slab', W, D, `translateY(${-H / 2}px) rotateX(-90deg)`);

  const back = face('f-wall', W, H, `translateZ(${-D / 2}px)`);
  back.append(Object.assign(el('div', 'baguette-strip'), { style: `top:${GAP - 4}px` }));
  const pBag = panel('baguette');
  Object.assign(pBag.style, { left: `${W / 2 - 160}px`, top: `${GAP + 16}px` });
  back.append(pBag);

  const left = face('f-wall', D, H, `translateX(${-W / 2}px) rotateY(90deg)`);
  left.append(Object.assign(el('div', 'led-glow'), { style: `top:${GAP}px` }));
  const pFl = panel('floating');
  Object.assign(pFl.style, { left: `${D / 2 - 160}px`, top: `${GAP + 22}px` });
  left.append(pFl);

  const right = face('f-wall f-wall--right', D, H, `translateX(${W / 2}px) rotateY(-90deg)`);
  right.append(el('div', 'window'));
  const pNi = panel('niche');
  // Врезка ближе к середине стены: у угла её перекрывает торец задней стены, справа окно со шторами.
  Object.assign(pNi.style, { left: '30px', top: `${GAP + 18}px`, transform: 'scale(.85)', transformOrigin: '0 0' });
  right.append(pNi);

  face('f-niche-board', D, GAP, `translate3d(${W / 2 - N}px, ${-H / 2 + GAP / 2}px, 0) rotateY(-90deg)`);
  for (const z of [0.13, 0.45]) face('f-curtain', D * 0.08, H - 10, `translate3d(${W / 2 - N / 2}px, 5px, ${D * z}px) rotateY(-90deg)`);

  const canvas = canvasFace('f-canvas');
  canvas.classList.add('face');
  Object.assign(canvas.style, { width: `${W - N}px`, height: `${D}px`, marginLeft: `${-(W - N) / 2}px`, marginTop: `${-D / 2}px` });
  world.append(canvas);
  const panels = { baguette: pBag, floating: pFl, niche: pNi };

  const section = $('ceiling3d');
  section.style.height = `${cfg.steps.length * 100}vh`;
  // Карточка шага k оказывается по центру экрана в середине его отрезка прокрутки ((k + 0,5) / n).
  const n = cfg.steps.length;
  stepsBox.style.paddingTop = '50vh';
  for (const node of stepNodes) node.style.height = `${((n - 1) * 100) / n}vh`;

  let current = -1;
  let scale = 1;
  const resize = () => {
    const stage = section.querySelector('.c3d__stage');
    scale = Math.min(stage.clientWidth / 1100, stage.clientHeight / 760);
    section.style.setProperty('--persp', `${Math.round(1000 * scale)}px`);
  };
  const render = () => {
    const rect = section.getBoundingClientRect();
    const p = scrollProgress(rect.top, rect.height, innerHeight);
    const cam = cameraAt(cfg.steps, p);
    world.style.transform = `scale3d(${scale}, ${scale}, ${scale}) ${cameraTransform(cam)}`;
    canvas.style.transform = `translate3d(${-N / 2}px, ${-H / 2 + GAP + cam.explode}px, 0) rotateX(-90deg)`;
    const i = stepIndex(p, cfg.steps.length);
    if (i !== current) {
      current = i;
      const s = cfg.steps[i];
      stepNodes.forEach((n, k) => n.classList.toggle('is-active', k === i));
      dots.forEach((d, k) => d.classList.toggle('is-active', k === i));
      for (const [host, node] of Object.entries(panels)) node.classList.toggle('is-hl', s.highlight.includes(host));
      $('textures').classList.toggle('is-visible', s.id === 'canvas');
      setActiveHotspots(s.id);
      tracker.step(i, cfg.steps.length);
    }
  };
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  };
  // Рендер только когда секция на экране (в Three.js так же останавливается цикл requestAnimationFrame).
  let visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) onScroll(); }).observe(section);
  addEventListener('scroll', () => { if (visible) onScroll(); }, { passive: true });
  addEventListener('resize', () => { resize(); onScroll(); });
  resize();
  render();
  setTexture('matte');
}
document.documentElement.dataset.ready = 'true';
