// Эталонная реализация формулы калькулятора «Мастер потолочник».
// Описание формулы — docs/TZ.md, раздел 2.6.3. Эта же логика переносится
// в модуль ocStore (PHP, серверный пересчёт) и во фронтенд (JS, мгновенный расчёт).
// Цены условные (Допущение) и в продакшене берутся из настроек модуля в админке.

export const DEFAULT_PRICING = Object.freeze({
  currency: 'RUB',
  minOrder: 6000, // минимальная сумма заказа, ₽
  // цена полотна с монтажом и стандартным профилем, ₽/м²
  canvas: Object.freeze({
    matte: { title: 'Матовое ПВХ', pricePerM2: 390 },
    glossy: { title: 'Глянцевое ПВХ', pricePerM2: 420 },
    satin: { title: 'Сатиновое ПВХ', pricePerM2: 420 },
    fabric: { title: 'Тканевое', pricePerM2: 1150 },
    colored: { title: 'Цветное ПВХ', pricePerM2: 520 },
    photo: { title: 'Фотопечать', pricePerM2: 1600 },
  }),
  includedCorners: 4, // углы, включённые в цену
  pricePerExtraCorner: 150, // ₽ за каждый угол сверх включённых
  // профиль по периметру, ₽/пог. м (стандартный включён в цену полотна)
  profile: Object.freeze({
    standard: { title: 'Стандартный (с маскировочной лентой)', pricePerM: 0 },
    shadow: { title: 'Теневой (теневой зазор)', pricePerM: 900 },
    floating: { title: 'Парящий (с LED-подсветкой)', pricePerM: 1600 },
    seamless: { title: 'Бесщелевой (EuroKraab и аналоги)', pricePerM: 1300 },
  }),
  items: Object.freeze({
    spotLight: { title: 'Точечный светильник (установка закладной)', price: 350 },
    chandelier: { title: 'Закладная под люстру', price: 600 },
    pipe: { title: 'Обвод трубы', price: 300 },
    lightLineM: { title: 'Световая линия, пог. м', price: 2500 },
    hiddenCorniceM: { title: 'Скрытый карниз (ниша), пог. м', price: 1400 },
    trackM: { title: 'Встроенный трек (магнитная система), пог. м', price: 3500 },
    dismantlingM2: { title: 'Демонтаж старого потолка, м²', price: 150 },
  }),
  // повышающие коэффициенты к итоговой сумме работ
  coefficients: Object.freeze({
    heightOver3m: 1.15, // высота помещения более 3 м
    multiLevel: 1.35, // двухуровневый / многоуровневый потолок
  }),
});

const round = (value) => Math.round(value);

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

/**
 * Рассчитать стоимость потолка.
 * @param {object} input
 * @param {number} input.area площадь, м² (1…500)
 * @param {string} input.canvas ключ типа полотна (см. pricing.canvas)
 * @param {number} [input.corners=4] количество углов (≥ 3)
 * @param {number} [input.perimeter] периметр, м; если не задан — оценивается как 4√S
 * @param {string} [input.profile='standard'] ключ профиля
 * @param {object} [input.items] количества доп. позиций: { spotLight: 6, chandelier: 1, ... }
 * @param {boolean} [input.heightOver3m=false]
 * @param {boolean} [input.multiLevel=false]
 * @param {number} [input.promoPercent=0] скидка по акции, % (0…50)
 * @param {object} [pricing=DEFAULT_PRICING]
 * @returns {{ total: number, subtotal: number, discount: number, minOrderApplied: boolean,
 *   perimeter: number, perimeterEstimated: boolean, lines: Array<{code: string, title: string, qty: number, unitPrice: number, sum: number}> }}
 */
export function calculate(input, pricing = DEFAULT_PRICING) {
  const {
    area,
    canvas,
    corners = pricing.includedCorners,
    perimeter,
    profile = 'standard',
    items = {},
    heightOver3m = false,
    multiLevel = false,
    promoPercent = 0,
  } = input ?? {};

  assertNumber('Площадь', area, { min: 1 });
  if (area > 500) throw new RangeError('Поле «Площадь»: не больше 500 м² — для больших объектов нужен замер');
  assertNumber('Количество углов', corners, { min: 3, integer: true });
  assertNumber('Скидка', promoPercent, { min: 0 });
  if (promoPercent > 50) throw new RangeError('Поле «Скидка»: не больше 50%');

  const canvasCfg = pricing.canvas[canvas];
  if (!canvasCfg) throw new RangeError(`Неизвестный тип полотна: ${canvas}`);
  const profileCfg = pricing.profile[profile];
  if (!profileCfg) throw new RangeError(`Неизвестный профиль: ${profile}`);

  const perimeterEstimated = perimeter === undefined || perimeter === null;
  const p = perimeterEstimated ? estimatePerimeter(area) : perimeter;
  assertNumber('Периметр', p, { min: 0 });

  const lines = [];
  const push = (code, title, qty, unitPrice) => {
    if (qty > 0 && unitPrice > 0) lines.push({ code, title, qty, unitPrice, sum: round(qty * unitPrice) });
  };

  push('canvas', canvasCfg.title, area, canvasCfg.pricePerM2);
  push('corners', 'Дополнительные углы', Math.max(0, corners - pricing.includedCorners), pricing.pricePerExtraCorner);
  push('profile', `Профиль: ${profileCfg.title}`, round(p * 100) / 100, profileCfg.pricePerM);

  for (const [code, qty] of Object.entries(items)) {
    const cfg = pricing.items[code];
    if (!cfg) throw new RangeError(`Неизвестная позиция: ${code}`);
    assertNumber(cfg.title, qty, { min: 0 });
    push(code, cfg.title, qty, cfg.price);
  }

  const base = lines.reduce((acc, line) => acc + line.sum, 0);
  let k = 1;
  if (heightOver3m) k *= pricing.coefficients.heightOver3m;
  if (multiLevel) k *= pricing.coefficients.multiLevel;
  const subtotal = round(base * k);
  const discount = round((subtotal * promoPercent) / 100);
  const afterDiscount = subtotal - discount;
  const minOrderApplied = afterDiscount < pricing.minOrder;
  const total = minOrderApplied ? pricing.minOrder : afterDiscount;

  return { total, subtotal, discount, minOrderApplied, perimeter: round(p * 100) / 100, perimeterEstimated, lines };
}

/**
 * Сериализация результата для передачи в форму заявки (скрытое поле calc_payload).
 * Сервер обязан пересчитать стоимость по этим входным данным и не доверять total из браузера.
 */
export function toLeadPayload(input, result) {
  return JSON.stringify({ v: 1, input, total: result.total, currency: 'RUB' });
}
