import { writeFileSync } from 'node:fs';
import { AREA_TIERS, DEFAULT_PRICING as pricing } from '../../../examples/calculator/calculator.mjs';

const rows = [];
const add = (group, code, title, unit, value, { tier = 0, material = null, own = false } = {}) => {
  const quote = (text) => "'" + text.replaceAll("'", "''") + "'";
  rows.push(`  (${quote(group + '.' + code)}, ${tier}, ${quote(group)}, ${quote(title)}, ${quote(unit)}, ${value}, ${material ? quote(material) : 'NULL'}, ${Number(own)})`);
};

for (const [code, canvas] of Object.entries(pricing.canvas)) {
  AREA_TIERS.forEach((tier, i) => add('canvas', code, canvas.title, 'm2', canvas.tiers[i], { tier, material: canvas.material }));
}
for (const [group, unit, priceField] of [
  ['install', 'm2', 'pricePerM2'], ['profile', 'm', 'pricePerM'],
  ['insert', 'm', 'pricePerM'], ['wall', 'm', 'pricePerM'],
]) {
  for (const [code, entry] of Object.entries(pricing[group])) {
    add(group, code, entry.title, unit, entry[priceField], entry);
  }
}
for (const [code, entry] of Object.entries(pricing.items)) {
  const unit = code.endsWith('M2') ? 'm2' : code.endsWith('M') ? 'm' : 'pcs';
  add('item', code, entry.title, unit, entry.price, entry);
}
add('item', 'extraCorner', 'Дополнительные углы', 'pcs', pricing.pricePerExtraCorner, { own: true });
add('coefficient', 'heightOver3m', 'Высота более 3 м', 'coef', pricing.coefficients.heightOver3m, { own: true });
add('setting', 'minOrder', 'Минимальный заказ', 'rub', pricing.minOrder, { own: true });
add('setting', 'includedCorners', 'Углы в базовой цене', 'pcs', pricing.includedCorners);
add('setting', 'maxDiscountPercent', 'Предельная скидка, %', 'coef', pricing.maxDiscountPercent);

writeFileSync(new URL('np-calc-prices.sql', import.meta.url), [
  '-- Сгенерировано build-calc-prices.mjs из examples/calculator/calculator.mjs.',
  'SET NAMES utf8mb4;',
  'INSERT INTO `oc_np_calc_price` (`code`, `tier_min_area`, `group_code`, `title`, `unit`, `price`, `material`, `is_own`) VALUES',
  rows.join(',\n'),
  'ON DUPLICATE KEY UPDATE `price_id` = `price_id`;',
  '',
].join('\n'));
