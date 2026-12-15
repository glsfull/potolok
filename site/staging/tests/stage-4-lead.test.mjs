import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { calculate } from '../../../examples/calculator/calculator.mjs';

const cases = [
  ...[1, 4.99, 5, 14.99, 15, 24.99, 25, 39.99, 40, 99.99, 100, 500]
    .map((area) => ({ area, canvas: 'matte' })),
  ...['satin', 'glossy', 'coldStretch', 'descor', 'clipso']
    .map((canvas) => ({ area: 27.5, canvas, perimeter: 24.875, corners: 6 })),
  ...['standard', 'shadow', 'floating', 'seamless']
    .map((profile) => ({ area: 40, canvas: 'satin', profile, insert: 'color', wall: 'tile', heightOver3m: true })),
  { area: 35, canvas: 'descor', perimeter: 0, corners: 3, wall: 'drywall' },
  { area: 4, canvas: 'matte', perimeter: null, wall: 'porcelain', promoPercent: [3, 3] },
  { area: 40, canvas: 'matte', promoPercent: 50, items: { spotLight: 13, chandelier: 2, curtainNicheM: 4.25 } },
  { area: 100, canvas: 'clipso', corners: 30, items: { lightLineM: 10, photoPrintM2: 36.5, trackM: 7.5 } },
  { area: 12, canvas: 'glossy', items: { pipe: 2, dismantlingM2: 12, hiddenCorniceBendM: 3.25 } },
];

test('26 смет, заявки, повтор доставки, права и календарь CRM на MariaDB', {
  skip: !(process.env.NP_TEST_DB_HOST || process.env.NP_TEST_DB_SOCKET) && 'Требуется одноразовый тестовый MariaDB',
}, () => {
  const script = fileURLToPath(new URL('./stage-4-lead.php', import.meta.url));
  const result = spawnSync('php', [script], { input: JSON.stringify(cases), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
  const { estimates, promoCases, promoEstimates, promoPricing } = JSON.parse(result.stdout);
  assert.equal(estimates.length, cases.length);
  cases.forEach((input, i) => assert.deepEqual(estimates[i], calculate(input), JSON.stringify(input)));
  promoCases.forEach((input, i) => assert.deepEqual(promoEstimates[i], calculate(input, promoPricing), JSON.stringify(input)));
});
