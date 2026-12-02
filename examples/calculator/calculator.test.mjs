import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculate, estimatePerimeter, toLeadPayload, tierIndex, canvasPricePerM2, installment, DEFAULT_PRICING, AREA_TIERS,
} from './calculator.mjs';

test('ступени площади как на master-bobr.ru: от 100 / 40 / 25 / 15 / 5 м²', () => {
  assert.deepEqual(AREA_TIERS, [100, 40, 25, 15, 5]);
  assert.equal(tierIndex(150), 0);
  assert.equal(tierIndex(100), 0);
  assert.equal(tierIndex(99.5), 1);
  assert.equal(tierIndex(40), 1);
  assert.equal(tierIndex(25), 2);
  assert.equal(tierIndex(20), 3);
  assert.equal(tierIndex(5), 4);
  assert.equal(tierIndex(3), 4); // меньше 5 м² — по самой дорогой ступени
  assert.equal(canvasPricePerM2('matte', 120), 319); // «от 319 ₽/м²» на сайте (Q9)
  assert.equal(canvasPricePerM2('glossy', 20), 516);
  assert.equal(canvasPricePerM2('clipso', 10), 1465);
});

test('пример из 2.6.3: кухня 20 м², глянец, P = 18 м, 6 углов, 6 светильников, люстра, 2 трубы', () => {
  const r = calculate({
    area: 20, canvas: 'glossy', perimeter: 18, corners: 6, items: { spotLight: 6, chandelier: 1, pipe: 2 },
  });
  // 20×516 + 20×150 + 18×244 + 18×60 + 2×150 + 6×520 + 592 + 2×353
  assert.equal(r.total, 10320 + 3000 + 4392 + 1080 + 300 + 3120 + 592 + 706);
  assert.equal(r.total, 23510);
  assert.equal(r.tier, 15);
  assert.deepEqual(r.lines.map((l) => l.code), ['canvas', 'install', 'profile', 'insert', 'corners', 'spotLight', 'chandelier', 'pipe']);
});

test('ПВХ без доп. позиций: полотно + натяжка + профиль + вставка по оценённому периметру', () => {
  const r = calculate({ area: 20, canvas: 'glossy' });
  assert.equal(r.perimeterEstimated, true);
  assert.equal(r.perimeter, 17.89);
  assert.equal(r.total, Math.round(20 * 516) + 20 * 150 + Math.round(17.89 * 244) + Math.round(17.89 * 60));
  assert.equal(r.total, 18758);
});

test('тканевое полотно: монтаж 871 ₽/м² вместо натяжки ПВХ', () => {
  const r = calculate({ area: 25, canvas: 'descor', perimeter: 20 });
  assert.equal(r.lines.find((l) => l.code === 'install').unitPrice, 871);
  assert.equal(r.total, 25 * 587 + 25 * 871 + 20 * 244 + 20 * 60);
});

test('периметр оценивается как 4√S, если не задан; явный периметр имеет приоритет', () => {
  assert.equal(estimatePerimeter(16), 16);
  const est = calculate({ area: 16, canvas: 'matte' });
  assert.equal(est.perimeter, 16);
  const explicit = calculate({ area: 16, canvas: 'matte', perimeter: 20 });
  assert.equal(explicit.perimeterEstimated, false);
  assert.equal(explicit.perimeter, 20);
});

test('специальный профиль заменяет стандартный и вставку', () => {
  const r = calculate({ area: 16, canvas: 'matte', profile: 'floating', perimeter: 16 });
  assert.equal(r.lines.some((l) => l.code === 'insert'), false);
  assert.equal(r.total, 16 * 438 + 16 * 150 + 16 * 1600);
});

test('цветная вставка и надбавка за монтаж в кафель', () => {
  const r = calculate({ area: 16, canvas: 'matte', perimeter: 16, insert: 'color', wall: 'tile' });
  assert.equal(r.total, 16 * 438 + 16 * 150 + 16 * 244 + 16 * 160 + 16 * 313);
});

test('второй уровень, ниша под шторы и подсветка считаются по погонным метрам', () => {
  const base = calculate({ area: 30, canvas: 'satin', perimeter: 22 }).total;
  const r = calculate({ area: 30, canvas: 'satin', perimeter: 22, items: { secondLevelLitM: 6, curtainNicheM: 4, ledStripM: 6 } });
  assert.equal(r.total - base, 6 * 2900 + 4 * 276 + 6 * 400);
});

test('коэффициент высоты применяется к сумме работ', () => {
  const plain = calculate({ area: 30, canvas: 'matte', perimeter: 22 });
  const high = calculate({ area: 30, canvas: 'matte', perimeter: 22, heightOver3m: true });
  assert.equal(high.subtotal, Math.round(plain.subtotal * 1.15));
});

test('скидки по акциям суммируются (−3% + −3%) и применяются к сумме после коэффициентов', () => {
  const r = calculate({ area: 40, canvas: 'satin', perimeter: 26, promoPercent: [3, 3] });
  const subtotal = 40 * 390 + 40 * 150 + 26 * 244 + 26 * 60;
  assert.equal(r.subtotal, subtotal);
  assert.equal(r.discount, Math.round(subtotal * 0.06));
  assert.equal(r.total, subtotal - r.discount);
  assert.equal(calculate({ area: 40, canvas: 'satin', perimeter: 26, promoPercent: 6 }).total, r.total);
});

test('рассрочка 0% на 4–8 месяцев', () => {
  assert.equal(installment(23510, 4), 5878);
  assert.equal(installment(23510, 8), 2939);
  assert.throws(() => installment(23510, 0), RangeError);
});

test('минимальная сумма заказа', () => {
  const r = calculate({ area: 2, canvas: 'matte', perimeter: 6 });
  assert.equal(r.minOrderApplied, true);
  assert.equal(r.total, DEFAULT_PRICING.minOrder);
});

test('минимальный заказ (выезд мастера или бригады) — 15 000 ₽ (решение заказчика 02.12.2026)', () => {
  assert.equal(DEFAULT_PRICING.minOrder, 15000);
  // 5 м² матового без светильников меньше минимума — итог поднимается до 15 000 ₽
  const small = calculate({ area: 5, canvas: 'matte', perimeter: 9 });
  assert.equal(small.minOrderApplied, true);
  assert.equal(small.total, 15000);
  // пример ТЗ (23 510 ₽) выше минимума — не меняется
  assert.equal(calculate({ area: 20, canvas: 'glossy', perimeter: 18, corners: 6, items: { spotLight: 6, chandelier: 1, pipe: 2 } }).minOrderApplied, false);
});

test('цены собственных позиций помечены own, а позиции образца — нет', () => {
  assert.equal(DEFAULT_PRICING.items.pipe.own, undefined);
  assert.equal(DEFAULT_PRICING.items.trackM.own, true);
  assert.equal(DEFAULT_PRICING.profile.floating.own, true);
});

test('валидация входных данных', () => {
  assert.throws(() => calculate({ area: 0, canvas: 'matte' }), RangeError);
  assert.throws(() => calculate({ area: 501, canvas: 'matte' }), RangeError);
  assert.throws(() => calculate({ area: 10, canvas: 'unknown' }), RangeError);
  assert.throws(() => calculate({ area: 10, canvas: 'matte', corners: 2 }), RangeError);
  assert.throws(() => calculate({ area: 10, canvas: 'matte', corners: 4.5 }), RangeError);
  assert.throws(() => calculate({ area: 10, canvas: 'matte', items: { rocket: 1 } }), RangeError);
  assert.throws(() => calculate({ area: 10, canvas: 'matte', items: { spotLight: -1 } }), RangeError);
  assert.throws(() => calculate({ area: 10, canvas: 'matte', promoPercent: 60 }), RangeError);
  assert.throws(() => calculate({ area: 10, canvas: 'matte', promoPercent: [30, 30] }), RangeError);
  assert.throws(() => calculate({ area: 10, canvas: 'matte', insert: 'gold' }), RangeError);
  assert.throws(() => calculate({ area: 10, canvas: 'matte', wall: 'glass' }), RangeError);
  assert.throws(() => calculate({ area: '10', canvas: 'matte' }), RangeError);
});

test('payload для заявки содержит входные данные и итог', () => {
  // 16 м² — выше минимального заказа 15 000 ₽ (при 12 м² итог 13 980 ₽ поднялся бы до минимума)
  const input = { area: 16, canvas: 'matte', perimeter: 14, items: { spotLight: 4 } };
  const payload = JSON.parse(toLeadPayload(input, calculate(input)));
  assert.equal(payload.v, 2);
  assert.deepEqual(payload.input, input);
  assert.equal(payload.total, 16 * 438 + 16 * 150 + 14 * 244 + 14 * 60 + 4 * 520);
});
