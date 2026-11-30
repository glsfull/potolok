import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate, estimatePerimeter, toLeadPayload, DEFAULT_PRICING } from './calculator.mjs';

test('базовый матовый потолок 18 м², 4 угла: только полотно', () => {
  const r = calculate({ area: 18, canvas: 'matte' });
  assert.equal(r.subtotal, 18 * 390);
  assert.equal(r.total, 7020);
  assert.equal(r.minOrderApplied, false);
  assert.equal(r.lines.length, 1);
});

test('доплата за углы сверх 4 и позиции освещения', () => {
  const r = calculate({ area: 20, canvas: 'glossy', corners: 6, items: { spotLight: 6, chandelier: 1, pipe: 2 } });
  // 20*420 + 2*150 + 6*350 + 600 + 2*300
  assert.equal(r.total, 8400 + 300 + 2100 + 600 + 600);
});

test('периметр оценивается как 4√S, если не задан', () => {
  assert.equal(estimatePerimeter(16), 16);
  const r = calculate({ area: 16, canvas: 'matte', profile: 'shadow' });
  assert.equal(r.perimeterEstimated, true);
  assert.equal(r.perimeter, 16);
  assert.equal(r.total, 16 * 390 + 16 * 900);
});

test('явный периметр имеет приоритет над оценкой', () => {
  const r = calculate({ area: 16, canvas: 'matte', profile: 'floating', perimeter: 20 });
  assert.equal(r.perimeterEstimated, false);
  assert.equal(r.total, 16 * 390 + 20 * 1600);
});

test('коэффициенты высоты и многоуровневости перемножаются', () => {
  const r = calculate({ area: 30, canvas: 'matte', heightOver3m: true, multiLevel: true });
  assert.equal(r.subtotal, Math.round(30 * 390 * 1.15 * 1.35));
});

test('скидка по акции применяется к сумме после коэффициентов', () => {
  const r = calculate({ area: 40, canvas: 'satin', promoPercent: 10 });
  assert.equal(r.subtotal, 16800);
  assert.equal(r.discount, 1680);
  assert.equal(r.total, 15120);
});

test('минимальная сумма заказа', () => {
  const r = calculate({ area: 5, canvas: 'matte' });
  assert.equal(r.minOrderApplied, true);
  assert.equal(r.total, DEFAULT_PRICING.minOrder);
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
  assert.throws(() => calculate({ area: '10', canvas: 'matte' }), RangeError);
});

test('payload для заявки содержит входные данные и итог', () => {
  const input = { area: 12, canvas: 'matte', items: { spotLight: 4 } };
  const payload = JSON.parse(toLeadPayload(input, calculate(input)));
  assert.equal(payload.v, 1);
  assert.deepEqual(payload.input, input);
  assert.equal(payload.total, 12 * 390 + 4 * 350);
});
