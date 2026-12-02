// Точки 3D-сцены на боевом сайте natyazhnyye-potolki.ru (задача #9): заказчик попросил реалистичную
// комнату и больше точек («Закладная под шкаф-купе», «Гардина»). На боевом сайте в
// potolki_np_ceiling3d_hotspot лежали 11 точек старой сцены, а сид np-seed.sql при повторе строки не
// меняет. site/production/sql/potolki-3d-hotspots.sql обновляет их до сцены и добавляет новые.
// Запуск: node --test site/production/tests/potolki-3d-hotspots.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const FILE = 'site/production/sql/potolki-3d-hotspots.sql';
const SQL = readFileSync(join(ROOT, FILE), 'utf8');
const scene = JSON.parse(readFileSync(join(ROOT, 'examples/ceiling-3d/scene-config.json'), 'utf8'));

test('файл совпадает с выводом генератора (node experiments/ceiling3d_seed_sql.mjs --refresh)', () => {
  const out = execFileSync(process.execPath, [join(ROOT, 'experiments/ceiling3d_seed_sql.mjs'), '--refresh'], { encoding: 'utf8' });
  assert.equal(SQL, out, `${FILE} устарел — пересоберите генератором`);
});

test('все точки сцены в том же порядке, включая «Закладную под шкаф-купе» и «Гардину»', () => {
  const codes = [...SQL.matchAll(/^ {2}\('main', '(\w+)'/gm)].map((m) => m[1]);
  assert.deepEqual(codes, scene.hotspots.map((h) => h.code));
  assert.ok(codes.length >= 30, `точек мало: ${codes.length}`);
  assert.ok(codes.includes('wardrobe') && codes.includes('curtainRail'));
  assert.match(SQL, /Закладная под шкаф-купе/);
  assert.match(SQL, /Гардин/);
});

test('только SET NAMES и одна идемпотентная вставка, повтор обновляет поля точки', () => {
  const stmts = SQL.replace(/^--.*$/gm, '').split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
  assert.equal(stmts.length, 2);
  assert.match(stmts[0], /^SET NAMES utf8mb4$/);
  assert.match(stmts[1], /^INSERT INTO `oc_np_ceiling3d_hotspot`/);
  assert.doesNotMatch(SQL, /\b(DELETE|DROP|TRUNCATE|ALTER|UPDATE `)/i);
  const tail = stmts[1].slice(stmts[1].lastIndexOf('ON DUPLICATE KEY UPDATE'));
  for (const c of ['host', 'steps', 'pos_left', 'pos_top', 'copies', 'title', 'text', 'price_code']) {
    assert.match(tail, new RegExp('`' + c + '` = VALUES\\(`' + c + '`\\)'), `повтор не обновляет ${c}`);
  }
  assert.doesNotMatch(tail, /`(scene|code|hotspot_id)` =/, 'ключ точки не меняется');
});
