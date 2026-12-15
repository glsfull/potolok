// Эталонная реализация формулы калькулятора «Натяжные потолки» (natyazhnyye-potolki.ru).
// Описание формулы — docs/TZ.md, раздел 2.6.3. Эта же логика переносится
// в модуль ocStore (PHP, серверный пересчёт) и во фронтенд (JS, мгновенный расчёт).
//
// Решение заказчика (Q9): цены — как на master-bobr.ru (прайс «Цены на натяжные потолки»,
// снят 30.11.2026): цена полотна зависит от площади (ступени «от 100 / 40 / 25 / 15 / 5 м²»),
// монтаж, профиль, вставка и работы считаются отдельными строками.
// Позиции, которых нет в прайсе образца (теневой, парящий и бесщелевой профиль, световые линии,
// треки, демонтаж, углы, минимальный заказ), — цены исполнителя, помечены `own: true`.
// В продакшене все цены берутся из справочника `oc_np_calc_price` в админке.

/** Ступени площади: цена полотна берётся по первой ступени, для которой S ≥ minArea. */
export const AREA_TIERS = Object.freeze([100, 40, 25, 15, 5]);

export const DEFAULT_PRICING = Object.freeze({
  currency: 'RUB',
  minOrder: 15000, // минимальный заказ = минимальный выезд мастера или бригады, ₽ (решение заказчика 02.12.2026, issue #9; было 6 000)
  // цена полотна, ₽/м², по ступеням AREA_TIERS (от 100 / 40 / 25 / 15 / 5 м²)
  canvas: Object.freeze({
    matte: { title: 'Матовое ПВХ (MSD)', material: 'pvc', tiers: [319, 365, 398, 438, 487] }, // 319 — цена «от» (Q9, 01.12.2026)
    satin: { title: 'Сатиновое ПВХ (MSD)', material: 'pvc', tiers: [360, 390, 425, 468, 520] },
    glossy: { title: 'Глянцевое ПВХ (MSD)', material: 'pvc', tiers: [397, 430, 469, 516, 573] },
    coldStretch: { title: 'ПВХ Cold Stretch (холодный монтаж)', material: 'pvc', tiers: [435, 495, 545, 595, 650] },
    descor: { title: 'Тканевое Descor', material: 'fabric', tiers: [502, 557, 587, 682, 686] },
    clipso: { title: 'Тканевое Clipso', material: 'fabric', tiers: [1075, 1151, 1240, 1343, 1465] },
  }),
  // монтаж полотна, ₽/м²
  install: Object.freeze({
    pvc: { title: 'Натяжка полотна ПВХ', pricePerM2: 150 },
    fabric: { title: 'Монтаж тканевого полотна', pricePerM2: 871 },
  }),
  includedCorners: 4, // углы, включённые в цену
  pricePerExtraCorner: 150, // ₽ за каждый угол сверх включённых (own)
  // профиль по периметру, ₽/пог. м. Стандартный требует маскировочную вставку,
  // специальные профили (own) заменяют стандартный профиль и вставку.
  profile: Object.freeze({
    standard: { title: 'Профиль стандартный (багет)', pricePerM: 244, needsInsert: true },
    shadow: { title: 'Профиль теневой (теневой зазор)', pricePerM: 900, own: true },
    floating: { title: 'Профиль парящий (с LED-подсветкой)', pricePerM: 1600, own: true },
    seamless: { title: 'Профиль бесщелевой (EuroKraab и аналоги)', pricePerM: 1300, own: true },
  }),
  insert: Object.freeze({
    white: { title: 'Маскировочная вставка белая', pricePerM: 60 },
    color: { title: 'Маскировочная вставка цветная', pricePerM: 160 },
  }),
  // надбавка к монтажу профиля по материалу стены, ₽/пог. м периметра
  wall: Object.freeze({
    concrete: { title: 'Стены: бетон, кирпич, штукатурка', pricePerM: 0 },
    drywall: { title: 'Монтаж профиля в ГКЛ', pricePerM: 120 },
    tile: { title: 'Монтаж профиля в кафель', pricePerM: 313 },
    porcelain: { title: 'Монтаж профиля в керамогранит', pricePerM: 1200 },
  }),
  items: Object.freeze({
    spotLight: { title: 'Установка светильника (точечного)', price: 520 },
    chandelierHook: { title: 'Люстра на крюк (закладная)', price: 372 },
    chandelier: { title: 'Люстра потолочная (закладная под планку)', price: 592 },
    wiringM: { title: 'Разводка проводки под освещение, пог. м', price: 158 },
    pipe: { title: 'Обвод трубы', price: 353 },
    conditioner: { title: 'Обвод кондиционера / вентиляции', price: 1128 },
    seamM: { title: 'Спайка полотен (шов), пог. м', price: 1550 },
    separatorM: { title: 'Разделительный профиль, пог. м', price: 1408 },
    wallReinforcementM: { title: 'Усиление стены (закладной брус), пог. м', price: 230 },
    hiddenCorniceM: { title: 'Скрытый карниз, пог. м', price: 450 },
    hiddenCorniceBendM: { title: 'Скрытый карниз с поворотом, пог. м', price: 1113 },
    curtainRailCeilingM: { title: 'Карниз на натяжной потолок, пог. м', price: 213 },
    curtainNicheM: { title: 'Ниша под шторы (монтаж карниза в нишу), пог. м', price: 276 },
    curtainRailM: { title: 'Гардина (потолочная шина), пог. м', price: 532 },
    secondLevelM: { title: 'Второй уровень прямой, пог. м', price: 2100 },
    secondLevelCurvedM: { title: 'Второй уровень криволинейный, пог. м', price: 2300 },
    secondLevelLitM: { title: 'Второй уровень прямой с подсветкой, пог. м', price: 2900 },
    secondLevelLitCurvedM: { title: 'Второй уровень криволинейный с подсветкой, пог. м', price: 3100 },
    ledStripM: { title: 'Светодиодная лента, пог. м', price: 400 },
    photoPrintM2: { title: 'Фотопечать на полотне, м²', price: 2200 },
    lightLineM: { title: 'Световая линия, пог. м', price: 2500, own: true },
    trackM: { title: 'Встроенный трек (магнитная система), пог. м', price: 3500, own: true },
    dismantlingM2: { title: 'Демонтаж старого потолка, м²', price: 150, own: true },
  }),
  // повышающий коэффициент к сумме работ (own)
  coefficients: Object.freeze({
    heightOver3m: 1.15, // высота помещения более 3 м
  }),
  maxDiscountPercent: 50, // суммарная скидка по акциям не больше, %
});

const round = (value) => Math.round(value);
const round2 = (value) => Math.round(value * 100) / 100;

function assertNumber(name, value, { min = 0, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min) {
    throw new RangeError(`Поле «${name}»: ожидается число не меньше ${min}`);
  }
  if (integer && !Number.isInteger(value)) {
    throw new RangeError(`Поле «${name}»: ожидается целое число`);
  }
}

/**
 * Оценка периметра, если пользователь его не указал: помещение считается квадратным.
 * P = 4 × √S
 */
export function estimatePerimeter(area) {
  return 4 * Math.sqrt(area);
}

/** Индекс ступени цены для площади: 0 — «от 100 м²», …, 4 — «от 5 м²» (и меньше 5 м²). */
export function tierIndex(area) {
  const i = AREA_TIERS.findIndex((min) => area >= min);
  return i === -1 ? AREA_TIERS.length - 1 : i;
}

/** Цена полотна за м² для площади («от … ₽/м²» на странице — это ступень «от 100 м²»). */
export function canvasPricePerM2(canvas, area, pricing = DEFAULT_PRICING) {
  const cfg = pricing.canvas[canvas];
  if (!cfg) throw new RangeError(`Неизвестный тип полотна: ${canvas}`);
  return cfg.tiers[tierIndex(area)];
}

/**
 * Рассчитать стоимость потолка.
 * @param {object} input
 * @param {number} input.area площадь, м² (1…500)
 * @param {string} input.canvas ключ полотна (см. pricing.canvas)
 * @param {number} [input.corners=4] количество углов (≥ 3)
 * @param {number} [input.perimeter] периметр, м; если не задан — оценивается как 4√S
 * @param {string} [input.profile='standard'] ключ профиля
 * @param {string} [input.insert='white'] ключ маскировочной вставки (для стандартного профиля)
 * @param {string} [input.wall='concrete'] материал стен (надбавка к монтажу профиля)
 * @param {object} [input.items] количества доп. позиций: { spotLight: 6, chandelier: 1, ... }
 * @param {boolean} [input.heightOver3m=false]
 * @param {number|number[]} [input.promoPercent=0] скидки по акциям, %: число или список суммирующихся скидок
 * @param {object} [pricing=DEFAULT_PRICING]
 */
export function calculate(input, pricing = DEFAULT_PRICING) {
  const {
    area,
    canvas,
    corners = pricing.includedCorners,
    perimeter,
    profile = 'standard',
    insert = 'white',
    wall = 'concrete',
    items = {},
    heightOver3m = false,
    promoPercent = 0,
  } = input ?? {};

  assertNumber('Площадь', area, { min: 1 });
  if (area > 500) throw new RangeError('Поле «Площадь»: не больше 500 м² — для больших объектов нужен замер');
  assertNumber('Количество углов', corners, { min: 3, integer: true });
  const promos = Array.isArray(promoPercent) ? promoPercent : [promoPercent];
  promos.forEach((p) => assertNumber('Скидка', p, { min: 0 }));
  const promoTotal = promos.reduce((a, b) => a + b, 0);
  if (promoTotal > pricing.maxDiscountPercent) {
    throw new RangeError(`Поле «Скидка»: суммарно не больше ${pricing.maxDiscountPercent}%`);
  }

  const canvasCfg = pricing.canvas[canvas];
  if (!canvasCfg) throw new RangeError(`Неизвестный тип полотна: ${canvas}`);
  const profileCfg = pricing.profile[profile];
  if (!profileCfg) throw new RangeError(`Неизвестный профиль: ${profile}`);
  const insertCfg = pricing.insert[insert];
  if (!insertCfg) throw new RangeError(`Неизвестная вставка: ${insert}`);
  const wallCfg = pricing.wall[wall];
  if (!wallCfg) throw new RangeError(`Неизвестный материал стен: ${wall}`);

  const perimeterEstimated = perimeter === undefined || perimeter === null;
  const p = perimeterEstimated ? estimatePerimeter(area) : perimeter;
  assertNumber('Периметр', p, { min: 0 });
  const pm = round2(p);

  const lines = [];
  const push = (code, title, qty, unitPrice) => {
    if (qty > 0 && unitPrice > 0) lines.push({ code, title, qty, unitPrice, sum: round(qty * unitPrice) });
  };

  const tier = tierIndex(area);
  push('canvas', `${canvasCfg.title}, ступень «от ${AREA_TIERS[tier]} м²»`, area, canvasCfg.tiers[tier]);
  const installCfg = pricing.install[canvasCfg.material];
  push('install', installCfg.title, area, installCfg.pricePerM2);
  push('profile', profileCfg.title, pm, profileCfg.pricePerM);
  if (profileCfg.needsInsert) push('insert', insertCfg.title, pm, insertCfg.pricePerM);
  push('wall', wallCfg.title, pm, wallCfg.pricePerM);
  push('corners', 'Дополнительные углы', Math.max(0, corners - pricing.includedCorners), pricing.pricePerExtraCorner);

  for (const [code, qty] of Object.entries(items)) {
    const cfg = pricing.items[code];
    if (!cfg) throw new RangeError(`Неизвестная позиция: ${code}`);
    assertNumber(cfg.title, qty, { min: 0 });
    push(code, cfg.title, qty, cfg.price);
  }

  const base = lines.reduce((acc, line) => acc + line.sum, 0);
  const k = heightOver3m ? pricing.coefficients.heightOver3m : 1;
  const subtotal = round(base * k);
  const codes = ['canvas.' + canvas, 'install.' + canvasCfg.material];
  if (pm > 0) {
    codes.push('profile.' + profile, 'wall.' + wall);
    if (profileCfg.needsInsert) codes.push('insert.' + insert);
  }
  for (const [code, qty] of Object.entries(items)) {
    if (qty > 0) codes.push('item.' + code);
  }
  const now = Math.floor(Date.now() / 1000);
  const promotions = (pricing.promotions ?? []).filter((promo) =>
    promo.expiresAt > now && (!promo.codes.length || promo.codes.some((code) => codes.includes(code))));
  const basisPoints = promotions.reduce((sum, promo) => sum + promo.basisPoints, 0);
  const percent = Math.min(promoTotal + basisPoints / 100, pricing.maxDiscountPercent, 50);
  const discount = round((subtotal * percent) / 100);
  const afterDiscount = subtotal - discount;
  const minOrderApplied = afterDiscount < pricing.minOrder;
  const total = minOrderApplied ? pricing.minOrder : afterDiscount;

  const result = { total, subtotal, discount, minOrderApplied, tier: AREA_TIERS[tier], perimeter: pm, perimeterEstimated, lines };
  if (promotions.length) result.promotions = promotions;
  return result;
}

/**
 * Платёж по рассрочке 0% (акция образца: 4–8 месяцев), ₽/мес., округление вверх до рубля.
 */
export function installment(total, months) {
  assertNumber('Срок рассрочки', months, { min: 1, integer: true });
  return Math.ceil(total / months);
}

/**
 * Сериализация результата для передачи в форму заявки (скрытое поле calc_payload).
 * Сервер обязан пересчитать стоимость по этим входным данным и не доверять total из браузера.
 */
export function toLeadPayload(input, result) {
  return JSON.stringify({ v: 2, input, total: result.total, currency: 'RUB' });
}
