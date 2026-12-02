// Раздел 6 сида site/staging/sql/np-seed.sql (точки 3D-сцены) из examples/ceiling-3d/scene-config.json.
// Запуск: node experiments/ceiling3d_seed_sql.mjs > /tmp/hotspots.sql — и вставить вместо старого INSERT.
// С флагом --refresh — site/production/sql/potolki-3d-hotspots.sql: та же вставка, но повтор обновляет
// все поля точки (на боевом сайте лежали 11 точек старой сцены с другими поверхностями и позициями).
// Сверку сида со сценой делает site/staging/tests/schema.test.mjs, файла --refresh —
// site/production/tests/potolki-3d-hotspots.test.mjs.
import { readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('../examples/ceiling-3d/scene-config.json', import.meta.url), 'utf8'));
const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`);
const num = (v) => v.toFixed(2);
const rows = cfg.hotspots.map((h, i) => `  ('main', ${[
  q(h.code), q(h.kind), q(h.host), q(h.steps.join(',')), num(h.left), num(h.top),
  h.copies ? q(JSON.stringify(h.copies)) : 'NULL', q(h.title), q(h.text), q(h.priceCode), q(h.url), (i + 1) * 10, 1,
].join(', ')})`);
const refresh = process.argv.includes('--refresh');
const cols = ['kind', 'host', 'steps', 'pos_left', 'pos_top', 'copies', 'title', 'text', 'price_code', 'target_url', 'sort', 'active'];
if (refresh) {
  console.log('-- Точки 3D-сцены на боевом сайте: обновление до сцены из examples/ceiling-3d/scene-config.json');
  console.log(`-- (${cfg.hotspots.length} точек). Собирает node experiments/ceiling3d_seed_sql.mjs --refresh; применяет`);
  console.log('-- site/production/sql.sh (копия базы перед применением). Повтор безопасен: строки ищутся по (scene, code).');
  console.log('SET NAMES utf8mb4;');
  console.log('');
}
console.log('INSERT INTO `oc_np_ceiling3d_hotspot`');
console.log('  (`scene`, `code`, `kind`, `host`, `steps`, `pos_left`, `pos_top`, `copies`, `title`, `text`, `price_code`, `target_url`, `sort`, `active`) VALUES');
console.log(rows.join(',\n'));
console.log(refresh
  ? `ON DUPLICATE KEY UPDATE\n${cols.map((c) => `  \`${c}\` = VALUES(\`${c}\`)`).join(',\n')};`
  : 'ON DUPLICATE KEY UPDATE `hotspot_id` = `hotspot_id`;');
