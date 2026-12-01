// Проверка маски телефона заглушки: node experiments/phone_mask_cases.mjs
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../site/stub/public_html/assets/js/site.js', import.meta.url), 'utf8');
const fn = src.match(/function phoneDigits[\s\S]*?\n  }\n/)[0];
const phoneDigits = new Function(fn + '; return phoneDigits;')();
const cases = [
  ['+7 (89161234567', '9161234567'], ['+7 (+7 916 123-45-67', '9161234567'], ['8 (916) 123-45-67', '9161234567'],
  ['9161234567', '9161234567'], ['+79161234567', '9161234567'], ['+7 (8', '8'], ['+7 (891) 612-34-567', '9161234567'],
  ['7 916 123 45 67', '9161234567'], ['+7 (800) 555-35-35', '8005553535'],
];
let fail = 0;
for (const [input, want] of cases) {
  const got = phoneDigits(input);
  if (got !== want) { fail++; console.log('FAIL', JSON.stringify(input), got, '!=', want); }
}
console.log(fail ? `${fail} failed` : `all ${cases.length} ok`);
process.exit(fail ? 1 : 0);
