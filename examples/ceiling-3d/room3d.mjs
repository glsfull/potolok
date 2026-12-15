// Отрисовка 3D-сцены «Потолок в разрезе» на Three.js (r180, лежит в vendor/three — без CDN и внешних запросов).
// Комната строится кодом из простых тел и процедурных текстур (паркет, штукатурка, бетон, ткань, ковёр, вечерний
// город за окном), поэтому моделей и картинок грузить не нужно. Положения светильников и закладных берутся из точек
// scene-config.json: точка, добавленная в админке, сразу видна на сцене. Камера, разрез и «опускание» полотна —
// из scene.mjs (cameraAt), здесь они только плавно догоняют цель и рисуются.
//
// Как сделан реализм: PBR-материалы, ACES-тонмаппинг, отражения окружения (RoomEnvironment), мягкие тени
// (считаются один раз — свет не двигается), свечение светильников и LED (UnrealBloom), глянцевое полотно — настоящее
// зеркальное отражение комнаты (Reflector). Разрез узла — секущая плоскость renderer.clippingPlanes; срез тел
// закрашивается сплошным цветом (обратные грани закрытых тел рисуются цветом «заливки разреза»).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { cameraPose, sectionFrame, hostPoint, fitFov, POSTER_ASPECT } from './scene.mjs';

// ---------- Процедурные текстуры (детерминированные: постеры и скриншоты не «прыгают») ----------
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = typeof document === 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  return t;
}

function noise(g, w, h, r, n, light, dark, size = 1.6) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() < 0.5 ? light : dark;
    const s = size * (0.5 + r());
    g.fillRect(r() * w, r() * h, s, s);
  }
}

const TEX = {
  parquet: (repeat) => canvasTexture(1024, 1024, (g, w, h) => {
    const r = rng(7);
    const rows = 8;
    const rh = h / rows;
    for (let y = 0; y < rows; y++) {
      let x = -r() * 500;
      while (x < w) {
        const len = 380 + r() * 420;
        const l = 52 + r() * 9;
        g.fillStyle = `hsl(${30 + r() * 6}, ${38 + r() * 10}%, ${l}%)`;
        g.fillRect(x, y * rh, len, rh);
        for (let k = 0; k < 26; k++) { // волокна
          const yy = y * rh + r() * rh;
          g.strokeStyle = `rgba(${90 + r() * 30}, ${55 + r() * 20}, 25, ${0.05 + r() * 0.1})`;
          g.lineWidth = 0.6 + r() * 1.6;
          g.beginPath();
          g.moveTo(x, yy);
          for (let s = 0; s <= len; s += 40) g.lineTo(x + s, yy + Math.sin(s / 90 + k) * (1 + r() * 2));
          g.stroke();
        }
        if (r() < 0.25) { // сучок
          const kx = x + r() * len;
          const ky = y * rh + rh * (0.3 + r() * 0.4);
          g.fillStyle = 'rgba(95, 60, 30, .35)';
          g.beginPath();
          g.ellipse(kx, ky, 9 + r() * 8, 4 + r() * 3, 0, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = 'rgba(60, 38, 20, .55)';
        g.fillRect(x, y * rh, 2, rh);
        x += len;
      }
      g.fillStyle = 'rgba(60, 38, 20, .5)';
      g.fillRect(0, y * rh, w, 2);
    }
  }, { repeat }),
  plaster: (repeat) => canvasTexture(512, 512, (g, w, h) => {
    const r = rng(11);
    g.fillStyle = '#f2f2f2';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      const x = r() * w;
      const y = r() * h;
      const rad = 30 + r() * 90;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, r() < 0.5 ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.035)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    noise(g, w, h, r, 9000, 'rgba(255,255,255,.12)', 'rgba(0,0,0,.05)');
  }, { repeat }),
  concrete: (repeat) => canvasTexture(512, 512, (g, w, h) => {
    const r = rng(23);
    g.fillStyle = '#a3a19c';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 80; i++) {
      const x = r() * w;
      const y = r() * h;
      const rad = 20 + r() * 110;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, r() < 0.5 ? 'rgba(255,255,255,.1)' : 'rgba(40,40,40,.1)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    noise(g, w, h, r, 14000, 'rgba(255,255,255,.18)', 'rgba(30,30,30,.18)', 1.4);
    noise(g, w, h, r, 500, 'rgba(70,70,70,.35)', 'rgba(50,50,50,.45)', 3);
  }, { repeat }),
  fabric: (repeat) => canvasTexture(256, 256, (g, w, h) => {
    const r = rng(5);
    g.fillStyle = '#e6e6e6';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.04})`; g.fillRect(0, y, w, 1); }
    for (let x = 0; x < w; x += 2) { g.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.05})`; g.fillRect(x, 0, 1, h); }
    noise(g, w, h, r, 2500, 'rgba(255,255,255,.25)', 'rgba(0,0,0,.12)', 1.8);
  }, { repeat }),
  wood: (repeat) => canvasTexture(512, 512, (g, w, h) => {
    const r = rng(17);
    g.fillStyle = '#c49a6c';
    g.fillRect(0, 0, w, h);
    for (let k = 0; k < 90; k++) {
      const x0 = r() * w;
      g.strokeStyle = `rgba(${100 + r() * 30}, ${62 + r() * 20}, 30, ${0.06 + r() * 0.12})`;
      g.lineWidth = 0.6 + r() * 2;
      g.beginPath();
      for (let y = 0; y <= h; y += 16) g.lineTo(x0 + Math.sin(y / 70 + k) * 4 + Math.sin(y / 23) * 1.2, y);
      g.stroke();
    }
  }, { repeat }),
  rug: () => canvasTexture(1024, 768, (g, w, h) => {
    const r = rng(31);
    g.fillStyle = '#e4ddd0';
    g.fillRect(0, 0, w, h);
    g.lineCap = 'round';
    const arcs = [['#3f4448', 0.18, 0.22, 260, 18], ['#b5674a', 0.72, 0.7, 210, 26], ['#8c8f66', 0.55, 0.15, 160, 14], ['#3f4448', 0.86, 0.3, 120, 10]];
    for (const [c, ax, ay, rad, lw] of arcs) {
      g.strokeStyle = c;
      g.lineWidth = lw;
      g.beginPath();
      g.arc(ax * w, ay * h, rad, Math.PI * (0.1 + r()), Math.PI * (1.2 + r()));
      g.stroke();
    }
    g.fillStyle = 'rgba(181,103,74,.85)';
    g.beginPath();
    g.arc(w * 0.3, h * 0.72, 70, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#3f4448';
    g.lineWidth = 6;
    g.strokeRect(24, 24, w - 48, h - 48);
    noise(g, w, h, r, 60000, 'rgba(255,255,255,.12)', 'rgba(0,0,0,.08)', 2.2);
  }),
  art: (seed, palette) => canvasTexture(512, 360, (g, w, h) => {
    const r = rng(seed);
    g.fillStyle = palette[0];
    g.fillRect(0, 0, w, h);
    g.fillStyle = palette[1];
    g.beginPath();
    g.arc(w * 0.38, h * 0.55, h * 0.3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = palette[2];
    g.beginPath();
    g.arc(w * 0.62, h * 0.62, h * 0.26, Math.PI, Math.PI * 2);
    g.fill();
    g.fillRect(w * 0.62 - h * 0.26, h * 0.62, h * 0.52, h * 0.08);
    g.strokeStyle = palette[3];
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(w * 0.12, h * 0.3);
    g.bezierCurveTo(w * 0.4, h * 0.05, w * 0.6, h * 0.45, w * 0.9, h * 0.22);
    g.stroke();
    noise(g, w, h, r, 9000, 'rgba(255,255,255,.08)', 'rgba(0,0,0,.06)', 1.5);
  }, { repeat: [1, 1] }),
  // Вечерний город за окном: сумерки, силуэты домов, горящие окна.
  city: (seed) => canvasTexture(2048, 1024, (g, w, h) => {
    const r = rng(seed);
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#1d2a4d');
    sky.addColorStop(0.45, '#4b5d8f');
    sky.addColorStop(0.68, '#c98f86');
    sky.addColorStop(0.8, '#f2b27c');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    for (let layer = 0; layer < 3; layer++) {
      let x = 0;
      const base = h * (0.7 + layer * 0.07);
      while (x < w) {
        const bw = 60 + r() * 160;
        const bh = (0.12 + r() * 0.3) * h * (1 - layer * 0.25);
        g.fillStyle = ['#38405a', '#272d40', '#191d29'][layer];
        g.fillRect(x, base - bh, bw, h - base + bh);
        for (let wy = base - bh + 10; wy < h; wy += 16) {
          for (let wx = x + 8; wx < x + bw - 10; wx += 14) {
            if (r() < 0.22 + layer * 0.08) {
              g.fillStyle = r() < 0.7 ? `rgba(255, 214, 150, ${0.55 + r() * 0.4})` : 'rgba(190, 215, 255, .6)';
              g.fillRect(wx, wy, 7, 9);
            }
          }
        }
        x += bw + r() * 12;
      }
    }
  }),
  // Мягкая засветка от LED на стене/шторах: аддитивное смешивание, чёрное ничего не добавляет.
  wash: () => canvasTexture(64, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#ffffff');
    gr.addColorStop(0.08, '#b8b8b8');
    gr.addColorStop(0.35, '#3a3a3a');
    gr.addColorStop(1, '#000000');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }),
  // Мягкая контактная тень под мебелью.
  blob: () => canvasTexture(256, 256, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,.55)');
    gr.addColorStop(0.55, 'rgba(0,0,0,.3)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }),
  grille: (kind) => canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#f4f4f2';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(0,0,0,.28)';
    g.fillStyle = 'rgba(0,0,0,.35)';
    if (kind === 'vent') {
      g.lineWidth = 5;
      for (let i = 1; i < 6; i++) { const s = i * 21; g.strokeRect(s, s, w - 2 * s, h - 2 * s); }
    } else {
      for (let y = 10; y < h; y += 12) for (let x = 10; x < w; x += 12) if (Math.hypot(x - w / 2, y - h / 2) < w * 0.46) g.fillRect(x, y, 4, 4);
    }
  }),
};

// ---------- Материалы ----------
// Закрытые тела рисуются с двух сторон; обратная грань видна только там, где тело разрезано секущей плоскостью, —
// её красим сплошным цветом, и разрез выглядит как заливка на архитектурном чертеже.
// Стены и плита в разрезе — со штриховкой, как на строительном чертеже (hatch: 1 — «/», −1 — «\\», 0 — без неё).
function capped(mat, cap, hatch = 0) {
  mat.side = THREE.DoubleSide;
  mat.shadowSide = THREE.BackSide;
  const capColor = new THREE.Color(cap);
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.capColor = { value: capColor };
    sh.uniforms.capHatch = { value: hatch };
    sh.fragmentShader = `uniform vec3 capColor;\nuniform float capHatch;\n${sh.fragmentShader.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
\tif (!gl_FrontFacing) {
\t\tfloat k = capHatch == 0.0 ? 1.0 : mix(0.72, 1.0, step(1.6, mod(gl_FragCoord.x + capHatch * gl_FragCoord.y, 9.0)));
\t\tgl_FragColor = vec4(capColor * k, 1.0);
\t}`,
    )}`;
  };
  mat.customProgramCacheKey = () => 'np-cap';
  return mat;
}
const std = (p, cap, hatch) => capped(new THREE.MeshStandardMaterial(p), cap ?? new THREE.Color(p.color ?? '#ffffff').multiplyScalar(0.55), hatch);
const glow = (hex, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });

// ---------- Геометрия ----------
function mesh(geo, mat, x = 0, y = 0, z = 0, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}
/** Профиль вдоль стены: сечение [[u, v], …] (u — от стены, v — вниз от плиты), вытянутое на length по направлению along. */
function profile(points, length, mat, origin, u, along) {
  const shape = new THREE.Shape(points.map(([a, b]) => new THREE.Vector2(a, -b)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
  const U = new THREE.Vector3(...u);
  const Y = new THREE.Vector3(0, 1, 0);
  const E = new THREE.Vector3().crossVectors(U, Y); // правая тройка — грани не выворачиваются
  geo.applyMatrix4(new THREE.Matrix4().makeBasis(U, Y, E));
  const m = mesh(geo, mat, ...origin);
  const dir = new THREE.Vector3(...along);
  if (dir.dot(E) < 0) m.position.addScaledVector(dir, length); // начинаем с другого конца
  return m;
}
/** Складки шторы: вертикальное полотно вдоль оси z (на стене x = const) или вдоль x (на стене z = const). */
function drape(axis, fixed, from, to, y0, y1, amp, period, mat) {
  const seg = Math.max(24, Math.round(((to - from) / period) * 12));
  const geo = new THREE.PlaneGeometry(to - from, y1 - y0, seg, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const a = pos.getX(i);
    pos.setZ(i, Math.sin(((a + (to - from) / 2) / period) * Math.PI * 2) * amp);
  }
  geo.computeVertexNormals();
  const m = mesh(geo, mat, 0, (y0 + y1) / 2, 0, { cast: false });
  if (axis === 'z') { m.rotation.y = -Math.PI / 2; m.position.set(fixed, (y0 + y1) / 2, (from + to) / 2); } else m.position.set((from + to) / 2, (y0 + y1) / 2, fixed);
  return m;
}
function contactShadow(tex, x, z, sx, sz, y = 0.004, rot = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: 0xffffff }));
  m.rotation.set(-Math.PI / 2, 0, rot);
  m.position.set(x, y, z);
  m.renderOrder = 1;
  return m;
}

// ---------- Сцена ----------
function buildRoom(cfg, compact) {
  /** Прямоугольное тело по границам (x0..x1, y0..y1, z0..z1); r > 0 — скруглённые рёбра. */
  function slab(mat, x0, x1, y0, y1, z0, z1, r = 0, opts) {
    const [w, h, d] = [x1 - x0, y1 - y0, z1 - z0];
    const radius = Math.min(r, w / 2, h / 2, d / 2);
    const geo = radius > 0
      ? new RoundedBoxGeometry(w, h, d, compact ? 1 : 3, radius)
      : new THREE.BoxGeometry(w, h, d);
    return mesh(geo, mat, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, opts);
  }
  const { w, d, h, gap, niche } = cfg.room;
  const X0 = -w / 2;
  const X1 = w / 2;
  const Z0 = -d / 2;
  const Z1 = d / 2;
  const T = 0.14; // толщина стен
  const yFilm = h - gap;
  const NX = X1 - niche; // край полотна у ниши
  const WX1 = X0 + 1.6; // шкаф-купе вдоль задней стены слева
  const WZ1 = Z0 + 0.6;
  const DOOR = [X1 - 1.25, X1 - 0.45]; // балконная дверь в задней стене
  const WIN = [-0.4, 1.2]; // окно в правой стене (по z)
  const WIN_Y = [0.85, 2.35];
  const pts = (code) => {
    const hs = cfg.hotspots.find((x) => x.code === code);
    return hs ? [[hs.left, hs.top], ...(hs.copies || [])].map(([l, t]) => hostPoint(cfg.room, hs.host, l, t, 0)) : [];
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#d8d4cd'); // за стенами (видно в разрезах) — светлый фон, как у макета в разрезе
  const film = new THREE.Group(); // полотно и всё, что на нём: опускается на шаге «Полотно»
  const fixed = new THREE.Group(); // закладные, проводка — остаются у плиты
  scene.add(film, fixed);

  const tex = {
    parquet: TEX.parquet([w / 1.12, d / 1.12]),
    plaster: TEX.plaster([3, 2]),
    concrete: TEX.concrete([4, 3]),
    fabric: TEX.fabric([6, 6]),
    wood: TEX.wood([1, 1]),
    blob: TEX.blob(),
    wash: TEX.wash(),
  };
  const M = {
    floor: std({ map: tex.parquet, roughness: 0.48, color: '#ffffff' }, '#8a8680', 1),
    wall: std({ map: tex.plaster, color: '#ece7df', roughness: 0.92 }, '#b59a80', -1),
    accent: std({ map: tex.plaster, color: '#b9b8a6', roughness: 0.92 }, '#b59a80', -1),
    gkl: std({ map: tex.plaster, color: '#ece7df', roughness: 0.92 }, '#e6e1d8', -1),
    concrete: std({ map: tex.concrete, color: '#ffffff', roughness: 0.95 }, '#8a8680', 1),
    white: std({ color: '#f5f5f2', roughness: 0.4 }, '#c8c8c3'),
    pvc: std({ color: '#f7f7f4', roughness: 0.35 }, '#fbfbf9'),
    alu: std({ color: '#c3c7cc', metalness: 0.85, roughness: 0.32 }, '#8f949b'),
    black: std({ color: '#1d1e20', roughness: 0.45, metalness: 0.3 }, '#111'),
    brass: std({ color: '#c8a46a', metalness: 1, roughness: 0.28 }, '#8a6c3c'),
    timber: std({ map: tex.wood, color: '#f1dcc0', roughness: 0.8 }, '#b8976c'),
    oak: std({ map: tex.wood, color: '#ffffff', roughness: 0.55 }, '#8a6440'),
    sofa: std({ map: tex.fabric, color: '#d4ccbf', roughness: 0.95 }, '#9b9284'),
    terracotta: std({ map: tex.fabric, color: '#b9674a', roughness: 0.9 }),
    mustard: std({ map: tex.fabric, color: '#c9a04a', roughness: 0.9 }),
    olive: std({ map: tex.fabric, color: '#7f8460', roughness: 0.9 }),
    leather: std({ color: '#93573a', roughness: 0.5 }),
    sand: std({ map: tex.fabric, color: '#cdbfa8', roughness: 0.85 }),
    mirror: std({ color: '#b8bbbe', metalness: 1, roughness: 0.08, envMapIntensity: 3.2 }, '#6d6b66'),
    ceramic: std({ color: '#e9e4da', roughness: 0.3 }),
    pot: std({ color: '#b8846a', roughness: 0.8 }),
    leaf: std({ color: '#4d6b42', roughness: 0.65, side: THREE.DoubleSide }),
    rug: std({ map: TEX.rug(), roughness: 1 }, '#8b857b'),
    rubber: std({ color: '#eeeeea', roughness: 0.7 }, '#c9c9c4'),
    harpoon: std({ color: '#5c6166', roughness: 0.6 }, '#2f3236'),
    curtain: new THREE.MeshPhysicalMaterial({ map: tex.fabric, color: '#b5a287', roughness: 0.95, sheen: 0.6, sheenColor: new THREE.Color('#e9dcc6'), side: THREE.DoubleSide }),
    tulle: new THREE.MeshStandardMaterial({ color: '#f7f4ee', roughness: 0.9, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#cfe0ef', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.18, envMapIntensity: 1.5 }),
    warm: glow('#ffd9a8', 6),
    led: glow('#ffcf96', 7),
    lineLed: glow('#fff1dc', 6),
  };

  // Пол, стены, плита (тела с толщиной: на разрезе видна заливка).
  scene.add(slab(M.floor, X0 - T, X1 + T, -0.12, 0, Z0 - T, Z1, 0, { cast: false }));
  const wallBack = (x0, x1, y0, y1) => slab(M.accent, x0, x1, y0, y1, Z0 - T, Z0, 0);
  scene.add(wallBack(X0 - T, DOOR[0], 0, h), wallBack(DOOR[1], X1 + T, 0, h), wallBack(DOOR[0], DOOR[1], 2.2, h));
  scene.add(slab(M.gkl, X0 - T, X0, 0, h, Z0 - T, Z1));
  const wallRight = (y0, y1, z0, z1) => slab(M.wall, X1, X1 + T, y0, y1, z0, z1);
  scene.add(wallRight(0, h, Z0 - T, WIN[0]), wallRight(0, h, WIN[1], Z1), wallRight(0, WIN_Y[0], WIN[0], WIN[1]), wallRight(WIN_Y[1], h, WIN[0], WIN[1]));
  scene.add(slab(M.concrete, X0 - T, X1 + T, h, h + 0.22, Z0 - T, Z1, 0, { cast: false }));

  // Плинтус.
  scene.add(slab(M.white, WX1, DOOR[0], 0, 0.07, Z0, Z0 + 0.014), slab(M.white, X0, X0 + 0.014, 0, 0.07, WZ1, Z1));
  scene.add(slab(M.white, X1 - 0.014, X1, 0, 0.07, Z0, WIN[0] - 0.02), slab(M.white, X1 - 0.014, X1, 0, 0.07, WIN[1] + 0.02, Z1));

  // Окно с вечерним городом, подоконник, радиатор, стояк.
  const frameW = 0.06;
  const xF = X1 + 0.05;
  scene.add(slab(M.pvc, xF - 0.035, xF + 0.035, WIN_Y[0], WIN_Y[1], WIN[0], WIN[0] + frameW), slab(M.pvc, xF - 0.035, xF + 0.035, WIN_Y[0], WIN_Y[1], WIN[1] - frameW, WIN[1]));
  scene.add(slab(M.pvc, xF - 0.035, xF + 0.035, WIN_Y[1] - frameW, WIN_Y[1], WIN[0], WIN[1]), slab(M.pvc, xF - 0.035, xF + 0.035, WIN_Y[0], WIN_Y[0] + frameW, WIN[0], WIN[1]));
  const mid = (WIN[0] + WIN[1]) / 2;
  scene.add(slab(M.pvc, xF - 0.035, xF + 0.035, WIN_Y[0], WIN_Y[1], mid - 0.035, mid + 0.035));
  const pane = mesh(new THREE.PlaneGeometry(WIN[1] - WIN[0], WIN_Y[1] - WIN_Y[0]), M.glass, xF, (WIN_Y[0] + WIN_Y[1]) / 2, mid, { cast: false });
  pane.rotation.y = -Math.PI / 2;
  scene.add(pane);
  scene.add(slab(M.white, X1 - 0.09, X1 + 0.02, WIN_Y[0] - 0.03, WIN_Y[0], WIN[0] - 0.05, WIN[1] + 0.05, 0.006));
  const rad = new THREE.Group();
  for (let z = 0.0; z < 1.0; z += 0.06) rad.add(slab(M.white, X1 - 0.11, X1 - 0.04, 0.14, 0.64, WIN[0] + 0.2 + z, WIN[0] + 0.245 + z, 0.008));
  scene.add(rad);
  const [pipe] = pts('pipe');
  if (pipe) {
    scene.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, h, 16), M.white, pipe[0], h / 2, pipe[2]));
    film.add(mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 24), M.white, pipe[0], yFilm - 0.006, pipe[2]));
  }
  const sky = (x, z, ry, seed, width) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 2), new THREE.MeshBasicMaterial({ map: TEX.city(seed), color: new THREE.Color(1.25, 1.25, 1.25) }));
    m.position.set(x, 1.2, z);
    m.rotation.y = ry;
    return m;
  };
  scene.add(sky(X1 + 5, mid, -Math.PI / 2, 3, 16), sky((DOOR[0] + DOOR[1]) / 2, Z0 - 5, 0, 9, 16));

  // Балконная дверь.
  const dz = Z0 - 0.06;
  scene.add(slab(M.pvc, DOOR[0], DOOR[0] + 0.07, 0, 2.2, dz - 0.035, dz + 0.035), slab(M.pvc, DOOR[1] - 0.07, DOOR[1], 0, 2.2, dz - 0.035, dz + 0.035));
  scene.add(slab(M.pvc, DOOR[0], DOOR[1], 2.13, 2.2, dz - 0.035, dz + 0.035), slab(M.pvc, DOOR[0], DOOR[1], 0, 0.3, dz - 0.03, dz + 0.03));
  const dpane = mesh(new THREE.PlaneGeometry(DOOR[1] - DOOR[0] - 0.14, 1.83), M.glass, (DOOR[0] + DOOR[1]) / 2, 1.215, dz, { cast: false });
  scene.add(dpane, slab(M.alu, DOOR[1] - 0.12, DOOR[1] - 0.1, 1.0, 1.16, dz + 0.035, dz + 0.06));

  // Полотно MSD: тонкое тело (2 мм) в форме комнаты без ниши и шкафа-купе.
  const outline = [[WX1, Z0 + 0.016], [NX, Z0 + 0.016], [NX, Z1], [X0 + 0.035, Z1], [X0 + 0.035, WZ1], [WX1, WZ1]];
  const filmShape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
  const filmGeo = new THREE.ExtrudeGeometry(filmShape, { depth: 0.002, bevelEnabled: false });
  filmGeo.rotateX(Math.PI / 2);
  const filmMat = capped(new THREE.MeshPhysicalMaterial({ color: '#f5f5f2', roughness: 0.92 }), '#d0d0cc');
  const filmMesh = mesh(filmGeo, filmMat, 0, yFilm, 0, { cast: false });
  film.add(filmMesh);
  // Глянец: настоящее отражение комнаты; рисуется только когда выбран глянец и нет разреза.
  const reflGeo = new THREE.ShapeGeometry(filmShape);
  reflGeo.rotateX(Math.PI / 2);
  const reflShader = {
    ...Reflector.ReflectorShader,
    uniforms: { ...Reflector.ReflectorShader.uniforms, mixK: { value: 0.62 }, alpha: { value: 1 } },
    fragmentShader: Reflector.ReflectorShader.fragmentShader
      .replace('uniform vec3 color;', 'uniform vec3 color;\nuniform float mixK;\nuniform float alpha;')
      .replace('gl_FragColor = vec4( blendOverlay( base.rgb, color ), 1.0 );', 'gl_FragColor = vec4( mix( color, base.rgb, mixK ), alpha );'),
  };
  const reflector = new Reflector(reflGeo, { color: new THREE.Color('#5a5a58'), textureWidth: 1024, textureHeight: 1024, shader: reflShader, multisample: compact ? 0 : 4 });
  reflector.position.y = yFilm - 0.0025;
  reflector.material.transparent = true;
  reflector.visible = false;
  film.add(reflector);

  // Узел «багет» вдоль задней стены, «парящий» — вдоль левой стены, ниша — у правой.
  const bagLen = NX - WX1;
  fixed.add(profile([[0, 0.03], [0.016, 0.03], [0.016, 0.052], [0.008, 0.052], [0.008, 0.058], [0, 0.058]], bagLen, M.pvc, [NX, h, Z0], [0, 0, 1], [-1, 0, 0]));
  fixed.add(profile([[0.008, 0.052], [0.018, 0.052], [0.018, 0.0585], [0.008, 0.0585]], bagLen, M.harpoon, [NX, h, Z0], [0, 0, 1], [-1, 0, 0]));
  fixed.add(profile([[0, 0.058], [0.02, 0.058], [0.022, 0.061], [0.018, 0.065], [0, 0.066]], bagLen, M.rubber, [NX, h, Z0], [0, 0, 1], [-1, 0, 0]));
  const flLen = Z1 - WZ1;
  fixed.add(profile([[0, 0.006], [0.04, 0.006], [0.04, 0.012], [0.036, 0.012], [0.036, 0.061], [0.03, 0.061], [0.03, 0.02], [0.008, 0.02], [0.008, 0.075], [0, 0.075]], flLen, M.alu, [X0, h, WZ1], [1, 0, 0], [0, 0, 1]));
  fixed.add(profile([[0.012, 0.035], [0.026, 0.035], [0.026, 0.039], [0.012, 0.039]], flLen, M.warm, [X0, h, WZ1], [1, 0, 0], [0, 0, 1]));
  fixed.add(profile([[0.008, 0.058], [0.03, 0.058], [0.03, 0.062], [0.008, 0.062]], flLen, M.lineLed, [X0, h, WZ1], [1, 0, 0], [0, 0, 1]));
  const washL = mesh(new THREE.PlaneGeometry(flLen, 1.3), new THREE.MeshBasicMaterial({ map: tex.wash, color: new THREE.Color('#ffc98f').multiplyScalar(0.33), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), X0 + 0.004, yFilm - 0.65, (WZ1 + Z1) / 2, { cast: false, receive: false });
  washL.rotation.y = Math.PI / 2;
  scene.add(washL);
  // Ниша: брус (край полотна), скрытый карниз в два ряда, подсветка штор, электрокарниз.
  fixed.add(slab(M.timber, NX, NX + 0.04, yFilm - 0.006, h, Z0, Z1));
  fixed.add(slab(M.pvc, NX - 0.004, NX + 0.002, yFilm - 0.006, yFilm + 0.012, Z0, Z1));
  fixed.add(profile([[0.015, 0], [0.105, 0], [0.105, 0.024], [0.09, 0.024], [0.09, 0.012], [0.068, 0.012], [0.068, 0.024], [0.052, 0.024], [0.052, 0.012], [0.03, 0.012], [0.03, 0.024], [0.015, 0.024]], d, M.alu, [X1, h, Z0], [-1, 0, 0], [0, 0, 1]));
  fixed.add(profile([[0.116, 0.036], [0.12, 0.036], [0.12, 0.05], [0.116, 0.05]], d, M.led, [X1, h, Z0], [-1, 0, 0], [0, 0, 1]));
  const motor = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 20), M.black, X1 - 0.075, h - 0.046, 1.24);
  motor.rotation.x = Math.PI / 2;
  fixed.add(motor);
  const washN = mesh(new THREE.PlaneGeometry(d, 1.6), new THREE.MeshBasicMaterial({ map: tex.wash, color: new THREE.Color('#ffd2a0').multiplyScalar(0.35), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), X1 - 0.11, yFilm - 0.8, 0, { cast: false, receive: false });
  washN.rotation.y = -Math.PI / 2;
  scene.add(washN);
  // Шторы и тюль из ниши.
  scene.add(drape('z', X1 - 0.08, Z0 + 0.25, WIN[0] + 0.05, 0.02, h - 0.026, 0.03, 0.13, M.curtain));
  scene.add(drape('z', X1 - 0.08, WIN[1] - 0.05, Z1 - 0.15, 0.02, h - 0.026, 0.03, 0.13, M.curtain));
  scene.add(drape('z', X1 - 0.045, WIN[0] - 0.1, WIN[1] + 0.1, 0.03, h - 0.026, 0.012, 0.07, M.tulle));

  // Шкаф-купе до потолка: корпус, двери (дуб и тонированное зеркало), направляющая.
  scene.add(slab(M.white, X0, WX1, 0, yFilm, Z0, WZ1 - 0.06));
  const half = (WX1 - X0) / 2;
  scene.add(slab(M.oak, X0 + 0.01, X0 + half + 0.02, 0.03, yFilm - 0.05, WZ1 - 0.06, WZ1 - 0.035, 0.004));
  scene.add(slab(M.mirror, X0 + half - 0.02, WX1 - 0.01, 0.03, yFilm - 0.05, WZ1 - 0.03, WZ1 - 0.005, 0.004));
  scene.add(slab(M.alu, X0, WX1, yFilm - 0.05, yFilm, WZ1 - 0.065, WZ1), slab(M.alu, X0, WX1, 0, 0.03, WZ1 - 0.065, WZ1));
  scene.add(contactShadow(tex.blob, (X0 + WX1) / 2, WZ1 + 0.05, WX1 - X0 + 0.3, 0.45));

  // Диван у задней стены, картина, журнальный столик, ковёр, кресло, торшер, растение.
  const sx = 0.2;
  const sz0 = Z0 + 0.05;
  const sofa = new THREE.Group();
  sofa.add(slab(M.sofa, sx - 1.15, sx + 1.15, 0.08, 0.34, sz0, sz0 + 0.95, 0.05));
  sofa.add(slab(M.sofa, sx - 1.15, sx + 1.15, 0.3, 0.82, sz0, sz0 + 0.2, 0.06));
  sofa.add(slab(M.sofa, sx - 1.15, sx - 0.95, 0.3, 0.6, sz0, sz0 + 0.95, 0.07), slab(M.sofa, sx + 0.95, sx + 1.15, 0.3, 0.6, sz0, sz0 + 0.95, 0.07));
  for (const k of [-1, 1]) {
    sofa.add(slab(M.sofa, sx + (k < 0 ? -0.95 : 0.005), sx + (k < 0 ? -0.005 : 0.95), 0.32, 0.47, sz0 + 0.2, sz0 + 0.93, 0.06));
    const back = slab(M.sofa, sx + (k < 0 ? -0.94 : 0.01), sx + (k < 0 ? -0.01 : 0.94), 0.45, 0.85, sz0 + 0.17, sz0 + 0.38, 0.08);
    back.rotation.x = -0.12;
    sofa.add(back);
  }
  const pillow = (m, x, rz) => { const p = slab(m, x - 0.21, x + 0.21, 0.5, 0.9, sz0 + 0.36, sz0 + 0.5, 0.06); p.rotation.set(-0.25, 0, rz); return p; };
  sofa.add(pillow(M.terracotta, sx - 0.7, 0.12), pillow(M.mustard, sx - 0.32, -0.06), pillow(M.olive, sx + 0.72, -0.1));
  for (const x of [sx - 1.08, sx + 1.08]) for (const z of [sz0 + 0.06, sz0 + 0.89]) sofa.add(mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.08, 10), M.black, x, 0.04, z));
  scene.add(sofa, contactShadow(tex.blob, sx, sz0 + 0.5, 2.7, 1.3, 0.016));
  scene.add(slab(M.black, sx - 0.56, sx + 0.56, 1.18, 1.94, Z0, Z0 + 0.03));
  const art = mesh(new THREE.PlaneGeometry(1.06, 0.72), new THREE.MeshStandardMaterial({ map: TEX.art(41, ['#e7dccb', '#c4694a', '#2e3b52', '#1d1e20']), roughness: 0.85 }), sx, 1.56, Z0 + 0.032, { cast: false });
  scene.add(art);
  scene.add(slab(M.rug, sx - 1.4, sx + 1.4, 0, 0.012, -1.85, 0.15, 0.004, { cast: false }));
  const [chand] = pts('chandelier');
  const tableAt = chand ? [chand[0], chand[2]] : [sx, -0.5];
  scene.add(mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.035, 64), M.oak, tableAt[0], 0.4, tableAt[1]));
  scene.add(mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.38, 48), M.black, tableAt[0], 0.2, tableAt[1]));
  scene.add(slab(M.terracotta, tableAt[0] - 0.2, tableAt[0] + 0.05, 0.418, 0.45, tableAt[1] - 0.15, tableAt[1] + 0.05, 0.004));
  const vase = new THREE.LatheGeometry([[0, 0], [0.07, 0], [0.09, 0.08], [0.06, 0.2], [0.035, 0.26], [0.04, 0.28], [0, 0.28]].map(([a, b]) => new THREE.Vector2(a, b)), 32);
  scene.add(mesh(vase, M.ceramic, tableAt[0] + 0.18, 0.418, tableAt[1] + 0.08));
  scene.add(contactShadow(tex.blob, tableAt[0], tableAt[1], 1.2, 1.2, 0.016));
  const chair = new THREE.Group();
  chair.add(slab(M.leather, -0.38, 0.38, 0.2, 0.42, -0.36, 0.36, 0.06), slab(M.leather, -0.38, 0.38, 0.38, 0.85, -0.36, -0.2, 0.06));
  chair.add(slab(M.leather, -0.42, -0.3, 0.2, 0.62, -0.36, 0.3, 0.05), slab(M.leather, 0.3, 0.42, 0.2, 0.62, -0.36, 0.3, 0.05));
  for (const x of [-0.36, 0.36]) for (const z of [-0.3, 0.3]) chair.add(mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.2, 10), M.black, x, 0.1, z));
  chair.position.set(-1.6, 0, 0.45);
  chair.rotation.y = Math.atan2(tableAt[0] + 1.6, tableAt[1] - 0.45);
  scene.add(chair, contactShadow(tex.blob, -1.6, 0.45, 1.1, 1.1, 0.016));
  const lamp = new THREE.Group();
  lamp.add(mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 32), M.black, 0, 0.01, 0), mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.45, 12), M.black, 0, 0.73, 0));
  lamp.add(mesh(new THREE.CylinderGeometry(0.17, 0.22, 0.3, 40, 1, true), new THREE.MeshStandardMaterial({ color: '#efe6d6', emissive: new THREE.Color('#ffcf94'), emissiveIntensity: 0.9, side: THREE.DoubleSide, roughness: 1 }), 0, 1.45, 0, { cast: false }));
  lamp.position.set(X0 + 0.35, 0, -0.75);
  scene.add(lamp);
  const lampLight = new THREE.PointLight('#ffcc8f', 2.2, 5, 2);
  lampLight.position.set(X0 + 0.35, 1.42, -0.75);
  scene.add(lampLight);
  const plant = new THREE.Group();
  plant.add(mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.4, 32), M.pot, 0, 0.2, 0));
  const pr = rng(3);
  for (let i = 0; i < 16; i++) {
    const leaf = mesh(new THREE.SphereGeometry(0.1, 12, 8), M.leaf, 0, 0, 0);
    leaf.scale.set(0.5, 2.4, 0.12);
    const a = (i / 16) * Math.PI * 2 + pr();
    const lean = 0.35 + pr() * 0.5;
    leaf.position.set(Math.sin(a) * 0.16 * lean * 2, 0.62 + pr() * 0.5, Math.cos(a) * 0.16 * lean * 2);
    leaf.rotation.set(Math.cos(a) * lean, 0, -Math.sin(a) * lean);
    plant.add(leaf);
  }
  plant.position.set(X1 - 0.38, 0, Z0 + 0.36);
  scene.add(plant, contactShadow(tex.blob, X1 - 0.38, Z0 + 0.36, 0.6, 0.6));

  // Обеденная зона под вторым уровнем.
  const pend = pts('pendant');
  const dining = pend.length ? [pend.reduce((s, p) => s + p[0], 0) / pend.length, pend[0][2]] : [1.5, 0.9];
  const [tx, tz] = dining;
  scene.add(slab(M.oak, tx - 0.75, tx + 0.75, 0.72, 0.76, tz - 0.43, tz + 0.43, 0.01));
  for (const x of [tx - 0.66, tx + 0.66]) for (const z of [tz - 0.34, tz + 0.34]) scene.add(slab(M.black, x - 0.02, x + 0.02, 0, 0.72, z - 0.02, z + 0.02));
  const chairAt = (x, z, ry) => {
    const c = new THREE.Group();
    c.add(slab(M.sand, -0.22, 0.22, 0.43, 0.48, -0.22, 0.22, 0.02), slab(M.sand, -0.22, 0.22, 0.48, 0.86, 0.18, 0.22, 0.02));
    for (const a of [-0.19, 0.19]) for (const b of [-0.19, 0.19]) c.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.43, 8), M.black, a, 0.215, b));
    c.position.set(x, 0, z);
    c.rotation.y = ry;
    return c;
  };
  scene.add(chairAt(tx - 0.33, tz - 0.62, Math.PI), chairAt(tx + 0.33, tz - 0.62, Math.PI), chairAt(tx - 0.33, tz + 0.62, 0), chairAt(tx + 0.33, tz + 0.62, 0));
  scene.add(mesh(vase, M.ceramic, tx + 0.1, 0.76, tz - 0.05), contactShadow(tex.blob, tx, tz, 2.2, 1.9, 0.004));

  // Кондиционер на задней стене над диваном, левее люстры.
  const [ac] = pts('conditioner');
  if (ac) {
    scene.add(slab(M.white, ac[0] - 0.42, ac[0] + 0.42, ac[1] - 0.14, ac[1] + 0.15, Z0, Z0 + 0.21, 0.04));
    scene.add(slab(M.black, ac[0] - 0.34, ac[0] + 0.34, ac[1] - 0.125, ac[1] - 0.1, Z0 + 0.18, Z0 + 0.212, 0.006));
  }

  // ---------- На полотне (опускаются вместе с ним) ----------
  const below = yFilm - 0.002;
  const disc = (r, mat, x, z, y = below - 0.002) => { const m = mesh(new THREE.CircleGeometry(r, 40), mat, x, y, z, { cast: false }); m.rotation.x = Math.PI / 2; return m; };
  const ring = (r, x, z) => { const m = mesh(new THREE.TorusGeometry(r, 0.006, 10, 40), M.white, x, below - 0.003, z, { cast: false }); m.rotation.x = Math.PI / 2; return m; };
  const spotLight = (x, y, z, tx2, ty, tz2, intensity = 9, angle = 0.8) => {
    // В компактном режиме светильники используют свечение материалов.
    if (compact) return;
    const L = new THREE.SpotLight('#ffd6a3', intensity, 0, angle, 0.85, 2);
    L.position.set(x, y, z);
    L.target.position.set(tx2, ty, tz2);
    film.add(L, L.target);
  };
  // Настоящий источник света — у каждого второго светильника (каждый источник дорог для мобильной видеокарты);
  // остальные светятся сами (bloom), а освещённость комнаты добирают общий свет и окружение.
  pts('spot').forEach(([x, , z], i) => {
    film.add(ring(0.042, x, z), disc(0.034, M.warm, x, z));
    if (i % 2 === 0) spotLight(x, below - 0.02, z, x, 0, z, 7, 0.85);
  });
  const [ss] = pts('surfaceSpot');
  if (ss) {
    film.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.15, 32), M.black, ss[0], below - 0.075, ss[2]), disc(0.03, M.warm, ss[0], ss[2], below - 0.152));
    spotLight(ss[0], below - 0.16, ss[2], ss[0] - 0.1, 0.8, Z0 + 0.4, 6, 0.6);
  }
  if (chand) {
    const [cx, , cz] = chand;
    const cy = below - 0.55;
    const ringC = mesh(new THREE.TorusGeometry(0.33, 0.016, 16, 96), M.brass, cx, cy, cz);
    ringC.rotation.x = Math.PI / 2;
    const inner = mesh(new THREE.TorusGeometry(0.33, 0.007, 8, 96), M.warm, cx, cy - 0.016, cz, { cast: false });
    inner.rotation.x = Math.PI / 2;
    film.add(ringC, inner, disc(0.07, M.white, cx, cz));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const cable = mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.55, 4), M.black, cx + Math.cos(a) * 0.16, below - 0.275, cz + Math.sin(a) * 0.16, { cast: false });
      cable.rotation.set(Math.sin(a) * 0.29, 0, -Math.cos(a) * 0.29);
      film.add(cable);
    }
    const L = new THREE.PointLight('#ffd09a', 4.5, 0, 2);
    L.position.set(cx, cy - 0.05, cz);
    film.add(L);
  }
  const [ll] = pts('lightLine');
  if (ll) {
    film.add(slab(M.lineLed, ll[0] - 0.025, ll[0] + 0.025, below - 0.006, below, ll[2] - 1.2, ll[2] + 1.2, 0, { cast: false }));
    film.add(slab(M.alu, ll[0] - 0.032, ll[0] - 0.025, below - 0.006, below, ll[2] - 1.2, ll[2] + 1.2, 0, { cast: false }), slab(M.alu, ll[0] + 0.025, ll[0] + 0.032, below - 0.006, below, ll[2] - 1.2, ll[2] + 1.2, 0, { cast: false }));
    if (!compact) {
      const L = new THREE.SpotLight('#fff0dc', 7, 0, 1.2, 1, 2);
      L.position.set(ll[0], below - 0.02, ll[2]);
      L.target.position.set(ll[0], 0, ll[2]);
      film.add(L, L.target);
    }
  }
  const [tr] = pts('track');
  if (tr) {
    film.add(slab(M.black, tr[0] - 1.0, tr[0] + 1.0, below - 0.012, below, tr[2] - 0.025, tr[2] + 0.025, 0, { cast: false }));
    for (const dx of [-0.6, 0, 0.6]) {
      const head = mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.12, 24), M.black, tr[0] + dx, below - 0.075, tr[2]);
      head.rotation.x = -0.45;
      film.add(head, disc(0.022, M.warm, tr[0] + dx, tr[2] - 0.03, below - 0.128));
    }
    spotLight(tr[0] - 0.3, below - 0.1, tr[2], sx - 0.2, 1.5, Z0, 8, 0.5);
    spotLight(tr[0] + 0.4, below - 0.1, tr[2], sx + 0.3, 1.5, Z0, 8, 0.5);
  }
  // Второй уровень с LED-контуром над столом, подвесы.
  const [sl] = pts('secondLevel');
  if (sl || pend.length) {
    const [x0, x1, z0, z1] = [tx - 0.78, tx + 0.78, tz - 0.62, tz + 0.62];
    const y0 = yFilm - 0.11;
    film.add(slab(M.white, x0, x1, y0, yFilm, z0, z1, 0, { cast: false }));
    for (const [a, b, c, e] of [[x0 - 0.012, x1 + 0.012, z0 - 0.012, z0], [x0 - 0.012, x1 + 0.012, z1, z1 + 0.012], [x0 - 0.012, x0, z0, z1], [x1, x1 + 0.012, z0, z1]]) {
      film.add(slab(M.led, a, b, yFilm - 0.012, yFilm - 0.004, c, e, 0, { cast: false }));
    }
    for (const [px, , pz] of pend) {
      const cord = mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.88, 6), M.black, px, y0 - 0.44, pz, { cast: false });
      const shade = mesh(new THREE.CylinderGeometry(0.035, 0.15, 0.17, 40, 1, false), M.black, px, y0 - 0.88 - 0.085, pz);
      film.add(cord, shade, disc(0.13, M.warm, px, pz, y0 - 1.05));
    }
    if (pend.length) { // один источник на все подвесы — над серединой стола
      const L = new THREE.PointLight('#ffcf94', 1.2 * pend.length, 0, 2);
      L.position.set(tx, y0 - 1.1, tz);
      film.add(L);
    }
  }
  const [cr] = pts('curtainRail');
  if (cr) {
    film.add(slab(M.alu, X1 - 1.4 - 0.02, NX - 0.03, below - 0.018, below, cr[2] - 0.03, cr[2] + 0.03, 0, { cast: false }));
    film.add(drape('x', cr[2], X1 - 1.38, NX - 0.05, 0.0, below - 0.02, 0.014, 0.08, M.tulle));
  }
  for (const [x, , z] of pts('speaker')) film.add(disc(0.1, new THREE.MeshStandardMaterial({ map: TEX.grille('speaker'), roughness: 0.6 }), x, z), ring(0.1, x, z));
  const [vent] = pts('vent');
  if (vent) {
    const v = mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshStandardMaterial({ map: TEX.grille('vent'), roughness: 0.6 }), vent[0], below - 0.004, vent[2], { cast: false });
    v.rotation.x = Math.PI / 2;
    film.add(v);
  }
  const [sd] = pts('smokeDetector');
  if (sd) film.add(mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.03, 32), M.white, sd[0], below - 0.015, sd[2]), disc(0.004, glow('#ff3b2f', 4), sd[0] + 0.03, sd[2], below - 0.031));
  const [hatch] = pts('hatch');
  if (hatch) {
    const [hx, , hz] = hatch;
    const line = (a, b, c, e) => slab(M.harpoon, a, b, below - 0.002, below, c, e, 0, { cast: false });
    film.add(line(hx - 0.2, hx + 0.2, hz - 0.2, hz - 0.197), line(hx - 0.2, hx + 0.2, hz + 0.197, hz + 0.2), line(hx - 0.2, hx - 0.197, hz - 0.2, hz + 0.2), line(hx + 0.197, hx + 0.2, hz - 0.2, hz + 0.2));
  }

  // ---------- Над полотном: закладные и проводка (видны, когда полотно опущено) ----------
  const ply = std({ map: tex.wood, color: '#e9cfa6', roughness: 0.85 }, '#b48d5e');
  const hanger = (x, z) => fixed.add(slab(M.alu, x - 0.008, x + 0.008, yFilm + 0.012, h, z - 0.001, z + 0.001, 0, { cast: false }));
  const platform = (x, z, s) => {
    fixed.add(slab(ply, x - s, x + s, yFilm + 0.002, yFilm + 0.014, z - s, z + s, 0, { cast: false }));
    hanger(x - s + 0.01, z);
    hanger(x + s - 0.01, z);
  };
  for (const [x, , z] of [...pts('spot'), ...pts('speaker'), ...pts('smokeDetector'), ...pts('surfaceSpot')]) platform(x, z, 0.07);
  if (chand) platform(chand[0], chand[2], 0.15);
  if (vent) platform(vent[0], vent[2], 0.18);
  const [wb] = pts('wardrobe');
  if (wb) fixed.add(slab(ply, X0, WX1, yFilm + 0.002, h, WZ1 - 0.05, WZ1, 0, { cast: false }));
  if (cr) fixed.add(slab(ply, X1 - 1.42, NX - 0.02, yFilm + 0.002, h, cr[2] - 0.03, cr[2] + 0.03, 0, { cast: false }));
  if (tr) fixed.add(slab(M.alu, tr[0] - 1.0, tr[0] + 1.0, yFilm + 0.002, yFilm + 0.03, tr[2] - 0.035, tr[2] + 0.035, 0, { cast: false }));
  if (ll) fixed.add(slab(M.alu, ll[0] - 0.04, ll[0] + 0.04, yFilm + 0.002, yFilm + 0.025, ll[2] - 1.2, ll[2] + 1.2, 0, { cast: false }));
  // Проводка в гофре от распределительной коробки к светильникам.
  const jb = [X0 + 0.12, h - 0.03, 0.4];
  fixed.add(slab(M.white, jb[0] - 0.06, jb[0] + 0.06, h - 0.05, h, jb[2] - 0.06, jb[2] + 0.06, 0.008, { cast: false }));
  const corr = std({ color: '#8f9399', roughness: 0.55 }, '#5e6166');
  const yW = h - 0.012;
  const run = (...stops) => {
    const p = [new THREE.Vector3(...jb)];
    for (const [x, z] of stops) p.push(new THREE.Vector3(x, yW, z));
    const curve = new THREE.CatmullRomCurve3(p, false, 'centripetal', 0.3);
    const segments = p.length * (compact ? 12 : 24);
    const radial = compact ? 6 : 8;
    fixed.add(mesh(new THREE.TubeGeometry(curve, segments, 0.009, radial, false), corr, 0, 0, 0, { cast: false }));
  };
  const S = pts('spot');
  const at2 = (p) => (p ? [p[0], p[2]] : null);
  const stops = (...xs) => xs.filter(Boolean);
  if (S.length) run(...stops([X0 + 0.5, 0.0], at2(S[0])));
  if (S.length > 2) run(...stops([X0 + 0.45, 1.1], at2(S[1]), at2(S[2])));
  run(...stops(at2(ll), at2(chand), at2(tr)));
  run(...stops([-0.4, 0.6], at2(sd), [0.6, 0.2], at2(vent), at2(pend[0]), S[4] && at2(S[4])));
  if (S.length > 3) run(...stops([0.0, 0.1], at2(chand) && [chand[0] + 0.6, chand[2] - 0.3], at2(S[3]), at2(cr)));

  // ---------- Свет ----------
  scene.add(new THREE.HemisphereLight('#f3ece2', '#5f5144', compact ? 0.6 : 0.4));
  const key = new THREE.SpotLight('#ffe2bf', 9, 0, 1.3, 1, 1.6); // общий тёплый свет с мягкими тенями
  key.position.set(0.3, h - 0.1, -0.2);
  key.target.position.set(0.3, 0, -0.2);
  key.castShadow = !compact;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 6;
  key.shadow.camera.near = 0.1;
  scene.add(key, key.target);
  const dusk = new THREE.DirectionalLight('#9db3dc', 0.9); // сумерки из окна
  dusk.position.set(X1 + 4, 3.2, mid + 0.6);
  dusk.target.position.set(0, 0.6, mid - 0.4);
  dusk.castShadow = !compact;
  dusk.shadow.mapSize.set(2048, 2048);
  Object.assign(dusk.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 14 });
  dusk.shadow.bias = -0.0005;
  dusk.shadow.normalBias = 0.02;
  dusk.shadow.radius = 4;
  scene.add(dusk, dusk.target);

  return { scene, film, filmMesh, filmMat, reflector };
}

// Параметры фактур полотна.
const FINISH = {
  matte: { roughness: 0.92, clearcoat: 0, sheen: 0 },
  satin: { roughness: 0.42, clearcoat: 0.15, clearcoatRoughness: 0.35, sheen: 0 },
  glossy: { roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03, sheen: 0 },
};

async function createPostProcessing(renderer, scene, camera) {
  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
    import('three/addons/postprocessing/EffectComposer.js'),
    import('three/addons/postprocessing/RenderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),
    import('three/addons/postprocessing/OutputPass.js'),
  ]);
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.4, 2.0);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  return { composer, bloom };
}

/**
 * Создаёт 3D-сцену в контейнере. Возвращает управление: setTarget(камера из cameraAt), setLayout(сдвиг кадра),
 * setTexture, resize, snapshot (постер). onFrame получает фактические параметры кадра — по ним app.mjs ставит точки.
 */
export async function createRoom3d(container, cfg, {
  onFrame = () => {}, onMoving = () => {}, maxPixelRatio = 1.75, size = null, compact = false, context,
} = {}) {
  const renderer = new THREE.WebGLRenderer({
    canvas: context?.canvas, context, antialias: false, powerPreference: 'high-performance',
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.enabled = !compact;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const cut = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 100);
  renderer.clippingPlanes = [cut]; // плоскость всегда одна (уводим далеко, когда разреза нет) — без перекомпиляции шейдеров
  if (container) {
    container.append(renderer.domElement);
    renderer.domElement.setAttribute('aria-hidden', 'true');
  }

  const { scene, film, filmMesh, filmMat, reflector } = buildRoom(cfg, compact);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = new RoomEnvironment();
  const environmentMap = pmrem.fromScene(environment, 0.04, 0.1, 100, { size: compact ? 128 : 256 });
  scene.environment = environmentMap.texture;
  scene.environmentIntensity = 0.3;
  environment.dispose();
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(50, 1.6, 0.01, 60);
  // На мобильной витрине отрисовываем комнату сразу в canvas, без полноэкранных проходов.
  const effects = compact ? null : await createPostProcessing(renderer, scene, camera);

  let W = 1;
  let H = 1;
  let pixelRatio;
  let layout = { shiftX: 0, shiftY: 0 };
  let texture = 'matte';
  let goal = null;
  let cur = null;
  let cutHost = null;
  let cutK = 0;
  let raf = 0;
  let last = 0;
  let view = null;
  let active = true;

  function resize(dimensions) {
    if (!container) size = dimensions || size;
    const [width, height] = size || [container.clientWidth, container.clientHeight];
    if (!width || !height) return;
    const ratio = size ? 1 : Math.min(window.devicePixelRatio || 1, maxPixelRatio);
    if (W === width && H === height && pixelRatio === ratio) return;
    W = width;
    H = height;
    pixelRatio = ratio;
    renderer.setPixelRatio(ratio);
    renderer.setSize(W, H, !size);
    if (effects) {
      effects.composer.setPixelRatio(ratio);
      effects.composer.setSize(W, H);
      effects.bloom.resolution.set(W, H);
    }
    reflector.getRenderTarget().setSize(Math.min(1024, W), Math.min(1024, H));
    request();
  }

  function applyTexture() {
    Object.assign(filmMat, FINISH[texture]);
    filmMat.needsUpdate = true;
  }

  function step(now) {
    raf = 0;
    if (!goal) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1;
    last = now;
    const k = cur ? 1 - Math.exp(-dt * 5.5) : 1;
    if (!cur) cur = { ...goal, focus: [...goal.focus] };
    let moving = false;
    const ease = (a, b) => { const v = a + (b - a) * k; if (Math.abs(b - v) > 1e-3) moving = true; else return b; return v; };
    for (const key of ['rx', 'ry', 'dist', 'fov', 'explode']) cur[key] = ease(cur[key], goal[key]);
    cur.focus = cur.focus.map((v, i) => ease(v, goal.focus[i]));
    // Разрез: другой узел — сначала убираем плоскость, потом заводим новую.
    const want = goal.cut.host;
    if (want !== cutHost) {
      cutK = ease(cutK, 0);
      if (cutK < 0.02) { cutK = 0; cutHost = want; moving = true; }
    } else cutK = ease(cutK, want ? goal.cut.strength : 0);
    render();
    if (moving) schedule();
    else { last = 0; onMoving(false); }
  }

  function render() {
    const aspect = W / H;
    const fov = fitFov(cur.fov, aspect, POSTER_ASPECT, 80);
    const pose = cameraPose(cur);
    camera.position.set(...pose.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(...pose.target);
    camera.fov = fov;
    camera.aspect = aspect;
    camera.setViewOffset(W, H, -layout.shiftX * W, -layout.shiftY * H, W, H);
    camera.updateProjectionMatrix();
    film.position.y = -cur.explode;
    const f = cutHost ? sectionFrame(cfg.room, cutHost) : null;
    if (f && cutK > 0) {
      const { axis, at, keep } = f.cut;
      const n = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0).multiplyScalar(keep);
      cut.normal.copy(n);
      cut.constant = -keep * at + (1 - cutK) ** 2 * 9;
    } else {
      cut.normal.set(-1, 0, 0);
      cut.constant = 100;
    }
    // Опущенное полотно становится полупрозрачным — видно закладные и проводку на плите.
    const see = Math.min(1, cur.explode / 0.4);
    filmMat.opacity = 1 - 0.72 * see;
    if (filmMat.transparent !== see > 0.001) {
      filmMat.transparent = see > 0.001;
      filmMat.depthWrite = !filmMat.transparent;
      filmMat.needsUpdate = true;
    }
    const glossy = texture === 'glossy' && cutK < 0.01;
    reflector.visible = glossy;
    reflector.material.uniforms.alpha.value = filmMat.opacity;
    filmMesh.visible = !glossy;
    if (effects) effects.composer.render();
    else renderer.render(scene, camera);
    view = { pose, fov, aspect, width: W, height: H, shiftX: layout.shiftX, shiftY: layout.shiftY, explode: cur.explode };
    onFrame(view);
  }

  function schedule() {
    if (active && !raf) {
      onMoving(true);
      raf = requestAnimationFrame(step);
    }
  }
  function request() { if (cur) schedule(); }

  resize();
  applyTexture();
  return {
    canvas: renderer.domElement,
    /** Цель камеры (результат cameraAt); immediate — без плавного перелёта (постер, первый кадр). */
    setTarget(cam, immediate = false) {
      goal = cam;
      if (immediate || !cur) {
        cur = { ...cam, focus: [...cam.focus] };
        cutHost = cam.cut.host;
        cutK = cam.cut.host ? cam.cut.strength : 0;
        render();
      } else schedule();
    },
    setActive(visible) {
      if (active === visible) return;
      active = visible;
      if (active) {
        request();
      } else {
        cancelAnimationFrame(raf);
        raf = 0;
        last = 0;
        onMoving(false);
      }
    },
    setLayout(l) { layout = { ...layout, ...l }; request(); },
    setTexture(t) {
      if (texture === t) return;
      texture = t;
      applyTexture();
      request();
    },
    resize,
    get view() { return view; },
    /** Постер текущего кадра (WebP), читается сразу после отрисовки — буфер ещё не очищен. */
    snapshot(type = 'image/webp', quality = 0.82) { render(); return renderer.domElement.toDataURL(type, quality); },
    dispose() {
      cancelAnimationFrame(raf);
      environmentMap.dispose();
      renderer.dispose();
    },
  };
}
