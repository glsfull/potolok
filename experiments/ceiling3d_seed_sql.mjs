// Раздел 6 сида site/staging/sql/np-seed.sql (точки 3D-сцены) из examples/ceiling-3d/scene-config.json.
// Запуск: node experiments/ceiling3d_seed_sql.mjs > /tmp/hotspots.sql — и вставить вместо старого INSERT.
// Сверку сида со сценой делает site/staging/tests/schema.test.mjs.
import { readFileSync } from 'node:fs';

const cfg = JSON.parse(readFileSync(new URL('../examples/ceiling-3d/scene-config.json', import.meta.url), 'utf8'));
const q = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "''")}'`);
const num = (v) => v.toFixed(2);
const rows = cfg.hotspots.map((h, i) => `  ('main', ${[
  q(h.code), q(h.kind), q(h.host), q(h.steps.join(',')), num(h.left), num(h.top),
  h.copies ? q(JSON.stringify(h.copies)) : 'NULL', q(h.title), q(h.text), q(h.priceCode), q(h.url), (i + 1) * 10, 1,
].join(', ')})`);
console.log('INSERT INTO `oc_np_ceiling3d_hotspot`');
console.log('  (`scene`, `code`, `kind`, `host`, `steps`, `pos_left`, `pos_top`, `copies`, `title`, `text`, `price_code`, `target_url`, `sort`, `active`) VALUES');
console.log(rows.join(',\n'));
console.log('ON DUPLICATE KEY UPDATE `hotspot_id` = `hotspot_id`;');
