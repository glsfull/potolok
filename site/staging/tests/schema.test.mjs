// Статические проверки SQL-схемы модулей np_* и начальных данных (этап 2).
// Запуск: node --test site/staging/tests/schema.test.mjs
// Без зависимостей: SQL разбирается простым сканером и регулярными выражениями.
// Если в системе есть mysqld/mariadbd и клиент mysql/mariadb, последний тест
// поднимает одноразовый сервер и дважды применяет схему и сид; иначе он пропускается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir, userInfo } from 'node:os';
import { join, dirname, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SCHEMA_PATH = join(ROOT, 'site/staging/sql/np-schema.sql');
const SEED_PATH = join(ROOT, 'site/staging/sql/np-seed.sql');
const TZ_PATH = join(ROOT, 'docs/TZ.md');
const SCENE_PATH = join(ROOT, 'examples/ceiling-3d/scene-config.json');

const schemaRaw = readFileSync(SCHEMA_PATH, 'utf8');
const seedRaw = readFileSync(SEED_PATH, 'utf8');
const tz = readFileSync(TZ_PATH, 'utf8');

// Префикс в файлах. Склеен из частей, чтобы сам тест не содержал литерал вне таблиц.
const PFX = 'o' + 'c_';
const MAX_INDEXED_VARCHAR = 191; // 191 × 4 байта utf8mb4 = 764 ≤ 767
const MAX_KEY_BYTES = 3072; // InnoDB, ROW_FORMAT=DYNAMIC, large prefix

// ---------------------------------------------------------------------------
// Сканер SQL: делит текст на операторы по «;» вне строк и комментариев.
// code — текст оператора без комментариев, строковые литералы заменены на ''.
// ---------------------------------------------------------------------------
function splitStatements(sql) {
  const out = [];
  let raw = '';
  let code = '';
  let i = 0;
  const flush = () => {
    if (code.trim()) out.push({ raw: raw.trim(), code: code.replace(/\s+/g, ' ').trim() });
    raw = '';
    code = '';
  };
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === '-' && next === '-' && /\s/.test(sql[i + 2] ?? ' ')) {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
      continue;
    }
    if (ch === '#') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      assert.notEqual(end, -1, 'незакрытый комментарий /* */');
      i = end + 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      let j = i + 1;
      for (;;) {
        assert.ok(j < sql.length, 'незакрытая строка в SQL');
        if (sql[j] === '\\') { j += 2; continue; }
        if (sql[j] === ch && sql[j + 1] === ch) { j += 2; continue; }
        if (sql[j] === ch) break;
        j++;
      }
      raw += sql.slice(i, j + 1);
      code += "''";
      i = j + 1;
      continue;
    }
    if (ch === '`') {
      const end = sql.indexOf('`', i + 1);
      raw += sql.slice(i, end + 1);
      code += sql.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (ch === ';') { flush(); i++; continue; }
    raw += ch;
    code += ch;
    i++;
  }
  flush();
  return out;
}

// Делит список по запятым верхнего уровня (вне скобок и строк).
function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let cur = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === '\\') { cur += text[++i]; continue; }
      if (ch === quote && text[i + 1] === quote) { cur += text[++i]; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

// Содержимое скобок, начиная с открывающей скобки на позиции start.
function balanced(text, start) {
  assert.equal(text[start], '(');
  let depth = 0;
  let quote = null;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote && text[i + 1] === quote) { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')' && --depth === 0) return { inner: text.slice(start + 1, i), end: i };
  }
  throw new Error('несбалансированные скобки');
}

function unquote(token) {
  const t = token.trim();
  if (/^NULL$/i.test(t)) return null;
  if (t.startsWith("'")) return t.slice(1, -1).replace(/''/g, "'").replace(/\\(.)/g, '$1');
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return t; // @переменная или выражение
}

// ---------------------------------------------------------------------------
// Разбор схемы
// ---------------------------------------------------------------------------
const TYPE_BYTES = {
  TINYINT: 1, SMALLINT: 2, MEDIUMINT: 3, INT: 4, BIGINT: 8,
  DATE: 3, DATETIME: 5, TIMESTAMP: 4, DECIMAL: 9,
};

function parseCreate(stmt) {
  const head = stmt.code.match(/^CREATE TABLE IF NOT EXISTS `(\w+)` \(/);
  assert.ok(head, `CREATE без IF NOT EXISTS или без имени в кавычках: ${stmt.code.slice(0, 80)}`);
  const name = head[1];
  const bodyCode = balanced(stmt.code, head[0].length - 1);
  const options = stmt.code.slice(bodyCode.end + 1);
  const rawHead = stmt.raw.match(/CREATE TABLE IF NOT EXISTS `\w+` \(/);
  const bodyRaw = balanced(stmt.raw, rawHead.index + rawHead[0].length - 1);
  const rawOptions = stmt.raw.slice(bodyRaw.end + 1);

  const columns = new Map();
  const keys = [];
  const fks = [];
  for (const item of splitTopLevel(bodyCode.inner)) {
    let m;
    if ((m = item.match(/^`(\w+)` (\w+)(?:\(([\d, ]+)\))?(.*)$/))) {
      const [, col, typeRaw, len, rest] = m;
      assert.ok(!columns.has(col), `${name}.${col}: колонка объявлена дважды`);
      const type = typeRaw.toUpperCase();
      columns.set(col, {
        name: col,
        type,
        len: len ? Number(len.split(',')[0]) : null,
        unsigned: /\bUNSIGNED\b/i.test(rest),
        notNull: /\bNOT NULL\b/i.test(rest),
        hasDefault: /\bDEFAULT\b/i.test(rest),
        autoInc: /\bAUTO_INCREMENT\b/i.test(rest),
        onUpdateNow: /\bON UPDATE CURRENT_TIMESTAMP\b/i.test(rest),
        rest,
      });
    } else if ((m = item.match(/^(PRIMARY KEY|UNIQUE KEY|UNIQUE INDEX|UNIQUE|KEY|INDEX)\s*(?:`(\w+)`)?\s*\(/i))) {
      const { inner } = balanced(item, m[0].length - 1);
      const parts = splitTopLevel(inner).map((p) => {
        const pm = p.match(/^`(\w+)`(?:\((\d+)\))?$/);
        assert.ok(pm, `${name}: функциональный или неразобранный индекс «${p}» (MySQL 5.7 не умеет)`);
        return { col: pm[1], prefix: pm[2] ? Number(pm[2]) : null };
      });
      const kind = /^PRIMARY/i.test(m[1]) ? 'primary' : /^UNIQUE/i.test(m[1]) ? 'unique' : 'key';
      keys.push({ kind, name: m[2] ?? 'PRIMARY', parts });
    } else if ((m = item.match(/^(?:CONSTRAINT(?: `\w+`)? )?FOREIGN KEY \(([^)]*)\) REFERENCES `(\w+)` \(([^)]*)\)(.*)$/i))) {
      const cols = (s) => [...s.matchAll(/`(\w+)`/g)].map((x) => x[1]);
      fks.push({ cols: cols(m[1]), refTable: m[2], refCols: cols(m[3]), rules: m[4], named: /^CONSTRAINT `/i.test(item) });
    } else {
      assert.fail(`${name}: неизвестный элемент определения «${item.slice(0, 60)}»`);
    }
  }
  const commentMatch = rawOptions.match(/COMMENT\s*=\s*'((?:[^']|'')*)'/i);
  return { name, columns, keys, fks, options, comment: commentMatch ? commentMatch[1] : null, raw: stmt.raw, code: stmt.code };
}

const schemaStmts = splitStatements(schemaRaw);
const tables = [];
for (const stmt of schemaStmts) {
  if (/^CREATE\b/i.test(stmt.code)) tables.push(parseCreate(stmt));
}
const tableByName = new Map(tables.map((t) => [t.name, t]));
const tableOrder = new Map(tables.map((t, i) => [t.name, i]));

// ---------------------------------------------------------------------------
// Разбор сида
// ---------------------------------------------------------------------------
const seedStmts = splitStatements(seedRaw);

function parseInsert(stmt) {
  const m = stmt.raw.match(/^INSERT(?: IGNORE)? INTO `(\w+)`\s*\(/i);
  if (!m) return null;
  const cols = balanced(stmt.raw, m[0].length - 1);
  const colNames = [...cols.inner.matchAll(/`(\w+)`/g)].map((x) => x[1]);
  let rest = stmt.raw.slice(cols.end + 1);
  const v = rest.match(/^\s*VALUES\s*/i);
  assert.ok(v, `INSERT в ${m[1]}: ожидается VALUES`);
  rest = rest.slice(v[0].length);
  const rows = [];
  let pos = 0;
  for (;;) {
    while (/[\s,]/.test(rest[pos] ?? '')) pos++;
    if (rest[pos] !== '(') break;
    const r = balanced(rest, pos);
    rows.push(splitTopLevel(r.inner).map(unquote));
    pos = r.end + 1;
  }
  const tail = rest.slice(pos).trim();
  return { table: m[1], cols: colNames, rows, tail, ignore: /^INSERT IGNORE/i.test(stmt.raw) };
}

const inserts = seedStmts.map(parseInsert).filter(Boolean);
const seedVars = new Map();
for (const stmt of seedStmts) {
  const m = stmt.raw.match(/^SET (@\w+)\s*=\s*\(SELECT `(\w+)` FROM `(\w+)` WHERE `(\w+)` = '([^']*)'\)$/i);
  if (m) seedVars.set(m[1], { column: m[2], table: m[3], where: m[4], value: m[5] });
}

// ---------------------------------------------------------------------------
// Тесты
// ---------------------------------------------------------------------------

test('все таблицы oc_np_* из ТЗ создаются схемой', () => {
  const re = new RegExp(`${PFX}np_[A-Za-z0-9_]+`, 'g');
  const fromTz = new Set([...tz.matchAll(re)].map((m) => m[0]).filter((t) => !t.endsWith('_'))); // oc_np_crm_* — маска
  assert.ok(fromTz.size >= 20, `в ТЗ найдено подозрительно мало таблиц: ${fromTz.size}`);
  const missing = [...fromTz].filter((t) => !tableByName.has(t));
  assert.deepEqual(missing, [], `нет CREATE для: ${missing.join(', ')}`);
});

test('каждая таблица: IF NOT EXISTS, префикс, InnoDB, utf8mb4, DYNAMIC, комментарий со ссылкой на ТЗ', () => {
  assert.ok(tables.length > 0);
  for (const stmt of schemaStmts) {
    if (/^CREATE\b/i.test(stmt.code)) {
      assert.match(stmt.code, /^CREATE TABLE IF NOT EXISTS `/, `нет IF NOT EXISTS: ${stmt.code.slice(0, 80)}`);
    }
  }
  for (const t of tables) {
    assert.match(t.name, new RegExp(`^${PFX}np_[a-z0-9_]+$`), `${t.name}: имя таблицы`);
    assert.match(t.options, /\bENGINE=InnoDB\b/, `${t.name}: ENGINE=InnoDB`);
    assert.match(t.options, /\bDEFAULT CHARSET=utf8mb4\b/, `${t.name}: utf8mb4`);
    assert.match(t.options, /\bCOLLATE=utf8mb4_unicode_ci\b/, `${t.name}: utf8mb4_unicode_ci`);
    assert.match(t.options, /\bROW_FORMAT=DYNAMIC\b/, `${t.name}: ROW_FORMAT=DYNAMIC`);
    assert.ok(t.comment, `${t.name}: нет COMMENT таблицы`);
    assert.match(t.comment, /ТЗ \d+\.\d+/, `${t.name}: COMMENT должен ссылаться на раздел ТЗ`);
    assert.ok(t.comment.length <= 2048, `${t.name}: COMMENT длиннее 2048 символов`);
  }
  const names = tables.map((t) => t.name);
  assert.equal(new Set(names).size, names.length, 'таблица создаётся дважды');
});

test('схема только создаёт: нет DROP, TRUNCATE, ALTER, DELETE, UPDATE', () => {
  for (const stmt of schemaStmts) {
    assert.match(stmt.code, /^(CREATE TABLE IF NOT EXISTS|SET NAMES)\b/i, `недопустимый оператор в схеме: ${stmt.code.slice(0, 80)}`);
  }
  for (const [file, stmts] of [['np-schema.sql', schemaStmts], ['np-seed.sql', seedStmts]]) {
    for (const stmt of stmts) {
      assert.doesNotMatch(stmt.code, /\b(DROP|TRUNCATE|RENAME TABLE)\b/i, `${file}: ${stmt.code.slice(0, 80)}`);
    }
  }
});

test('совместимость с MySQL 5.7: без CHECK, генерируемых колонок, DEFAULT у JSON/TEXT', () => {
  for (const t of tables) {
    assert.doesNotMatch(t.code, /\bCHECK\s*\(/i, `${t.name}: CHECK не работает в MySQL 5.7`);
    assert.doesNotMatch(t.code, /\bGENERATED ALWAYS\b|\bAS \(/i, `${t.name}: генерируемые колонки`);
    for (const c of t.columns.values()) {
      if (['JSON', 'TEXT', 'MEDIUMTEXT', 'LONGTEXT', 'BLOB'].includes(c.type)) {
        assert.ok(!c.hasDefault, `${t.name}.${c.name}: у ${c.type} не может быть DEFAULT в MySQL 5.7`);
      }
      if (c.type === 'DATETIME' || c.type === 'TIMESTAMP') {
        assert.doesNotMatch(c.rest, /DEFAULT '0000/, `${t.name}.${c.name}: нулевая дата (NO_ZERO_DATE)`);
      }
    }
  }
});

test('у каждой таблицы есть created_at и updated_at (ON UPDATE CURRENT_TIMESTAMP)', () => {
  for (const t of tables) {
    const created = t.columns.get('created_at');
    const updated = t.columns.get('updated_at');
    assert.ok(created && created.notNull && /DEFAULT CURRENT_TIMESTAMP/i.test(created.rest), `${t.name}.created_at`);
    assert.ok(updated && updated.notNull && updated.onUpdateNow, `${t.name}.updated_at`);
  }
});

test('у каждой таблицы есть PRIMARY KEY, имена индексов уникальны, колонки индексов существуют', () => {
  for (const t of tables) {
    assert.equal(t.keys.filter((k) => k.kind === 'primary').length, 1, `${t.name}: PRIMARY KEY`);
    const names = t.keys.filter((k) => k.kind !== 'primary').map((k) => k.name);
    assert.equal(new Set(names).size, names.length, `${t.name}: повтор имени индекса`);
    for (const k of t.keys) {
      for (const p of k.parts) assert.ok(t.columns.has(p.col), `${t.name}.${k.name}: нет колонки ${p.col}`);
    }
    for (const c of t.columns.values()) {
      if (c.autoInc) {
        const pk = t.keys.find((k) => k.kind === 'primary');
        assert.equal(pk.parts[0].col, c.name, `${t.name}: AUTO_INCREMENT не первая колонка PK`);
      }
    }
  }
});

test('индексируемые VARCHAR ≤ 191 символа (или префикс ≤ 191), ключ ≤ 3072 байт', () => {
  for (const t of tables) {
    for (const k of t.keys) {
      let bytes = 0;
      for (const p of k.parts) {
        const c = t.columns.get(p.col);
        if (['VARCHAR', 'CHAR'].includes(c.type)) {
          const effective = p.prefix ?? c.len;
          assert.ok(effective <= MAX_INDEXED_VARCHAR,
            `${t.name}.${k.name}: ${c.name} ${c.type}(${c.len}) индексируется целиком, нужен префикс ≤ ${MAX_INDEXED_VARCHAR}`);
          if (p.prefix) assert.ok(p.prefix <= c.len, `${t.name}.${k.name}: префикс длиннее колонки`);
          bytes += effective * 4 + (c.type === 'VARCHAR' ? 2 : 0);
        } else if (['TEXT', 'MEDIUMTEXT', 'LONGTEXT', 'BLOB', 'JSON'].includes(c.type)) {
          assert.ok(c.type !== 'JSON', `${t.name}.${k.name}: JSON нельзя индексировать`);
          assert.ok(p.prefix && p.prefix <= MAX_INDEXED_VARCHAR, `${t.name}.${k.name}: ${c.type} без префикса ≤ 191`);
          bytes += p.prefix * 4 + 2;
        } else {
          assert.ok(TYPE_BYTES[c.type], `${t.name}.${c.name}: неизвестный тип ${c.type}`);
          bytes += TYPE_BYTES[c.type];
        }
      }
      assert.ok(bytes <= MAX_KEY_BYTES, `${t.name}.${k.name}: ${bytes} байт > ${MAX_KEY_BYTES}`);
    }
  }
});

test('внешние ключи: только на таблицы np, созданные раньше; колонка проиндексирована; типы совпадают', () => {
  let total = 0;
  for (const t of tables) {
    for (const fk of t.fks) {
      total++;
      const where = `${t.name}(${fk.cols.join(',')}) → ${fk.refTable}`;
      assert.match(fk.refTable, new RegExp(`^${PFX}np_`), `${where}: FK на штатную таблицу ocStore запрещён`);
      assert.ok(tableByName.has(fk.refTable), `${where}: таблица не создаётся`);
      assert.ok(tableOrder.get(fk.refTable) <= tableOrder.get(t.name), `${where}: целевая таблица создаётся позже`);
      assert.ok(!fk.named, `${where}: имя ограничения не задаём — InnoDB даёт <таблица>_ibfk_N, уникальное для любого префикса`);
      assert.match(fk.rules, /\bON DELETE (CASCADE|SET NULL|RESTRICT|NO ACTION)\b/i, `${where}: нет ON DELETE`);

      const ref = tableByName.get(fk.refTable);
      const refUnique = ref.keys.some((k) => k.kind !== 'key' && k.parts.length === fk.refCols.length
        && k.parts.every((p, i) => p.col === fk.refCols[i] && !p.prefix));
      assert.ok(refUnique, `${where}: ссылка не на PRIMARY/UNIQUE`);

      const indexed = t.keys.some((k) => fk.cols.every((c, i) => k.parts[i]?.col === c));
      assert.ok(indexed, `${where}: колонка FK должна быть первой в индексе`);

      fk.cols.forEach((c, i) => {
        const a = t.columns.get(c);
        const b = ref.columns.get(fk.refCols[i]);
        assert.ok(a && b, `${where}: нет колонки`);
        assert.equal(`${a.type} ${a.unsigned}`, `${b.type} ${b.unsigned}`, `${where}: типы ${c} и ${fk.refCols[i]} различаются`);
        if (/ON DELETE SET NULL/i.test(fk.rules)) assert.ok(!a.notNull, `${where}: SET NULL на NOT NULL колонке`);
      });
    }
  }
  assert.ok(total >= 30, `внешних ключей подозрительно мало: ${total}`);
});

test('литерал префикса встречается только в именах таблиц в обратных кавычках', () => {
  for (const [file, text] of [['np-schema.sql', schemaRaw], ['np-seed.sql', seedRaw]]) {
    const stripped = text.replace(new RegExp('`' + PFX + 'np_\\w+`', 'g'), '');
    const lines = stripped.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => l.includes(PFX));
    assert.deepEqual(lines, [], `${file}: подстрока «${PFX}» вне имени таблицы — её заменит sed`);
    const deployed = text.replaceAll('`' + PFX, '`stg_');
    assert.ok(!deployed.includes(PFX), `${file}: после замены префикса осталась подстрока`);
  }
});

test('сид: только INSERT … ON DUPLICATE KEY / IGNORE и SET, в существующие таблицы и колонки', () => {
  assert.ok(inserts.length >= 5);
  for (const stmt of seedStmts) {
    assert.match(stmt.code, /^(SET |INSERT )/i, `недопустимый оператор в сиде: ${stmt.code.slice(0, 80)}`);
    for (const m of stmt.raw.matchAll(/`(\w+)`/g)) {
      if (m[1].startsWith(PFX)) assert.ok(tableByName.has(m[1]), `сид обращается к несозданной таблице ${m[1]}`);
    }
  }
  for (const ins of inserts) {
    const t = tableByName.get(ins.table);
    assert.ok(t, `INSERT в несозданную таблицу ${ins.table}`);
    assert.ok(ins.ignore || /^ON DUPLICATE KEY UPDATE\b/i.test(ins.tail), `${ins.table}: INSERT неидемпотентен`);
    for (const c of ins.cols) assert.ok(t.columns.has(c), `${ins.table}: нет колонки ${c}`);
    // В строке должен быть полностью заполнен хотя бы один уникальный ключ — иначе повтор продублирует строки.
    const uniq = t.keys.filter((k) => k.kind !== 'key' && k.parts.every((p) => ins.cols.includes(p.col)));
    assert.ok(uniq.length, `${ins.table}: вставка не покрывает ни один UNIQUE — повтор создаст дубли`);
    const required = [...t.columns.values()].filter((c) => c.notNull && !c.hasDefault && !c.autoInc);
    for (const c of required) assert.ok(ins.cols.includes(c.name), `${ins.table}: не задана NOT NULL колонка ${c.name}`);
    for (const row of ins.rows) {
      assert.equal(row.length, ins.cols.length, `${ins.table}: число значений ≠ числу колонок`);
      assert.ok(uniq.some((k) => k.parts.every((p) => row[ins.cols.indexOf(p.col)] !== null)),
        `${ins.table}: в уникальном ключе NULL — повтор создаст дубль`);
      row.forEach((v, i) => {
        const c = t.columns.get(ins.cols[i]);
        if (v === null) { assert.ok(!c.notNull, `${ins.table}.${c.name}: NULL в NOT NULL`); return; }
        if (typeof v === 'string' && v.startsWith('@')) {
          assert.ok(seedVars.has(v), `${ins.table}: переменная ${v} не объявлена`);
          return;
        }
        if (c.type === 'JSON') assert.doesNotThrow(() => JSON.parse(v), `${ins.table}.${c.name}: невалидный JSON ${v}`);
        if (['VARCHAR', 'CHAR'].includes(c.type)) {
          assert.ok([...String(v)].length <= c.len, `${ins.table}.${c.name}: «${v}» длиннее ${c.len}`);
        }
      });
    }
  }
  for (const [name, v] of seedVars) {
    const t = tableByName.get(v.table);
    assert.ok(t && t.columns.has(v.column) && t.columns.has(v.where), `${name}: ссылка на несуществующую колонку`);
  }
});

test('этапы воронок в сиде совпадают с ТЗ 2.6.10 по названиям, количеству и порядку', () => {
  const section = tz.slice(tz.indexOf('### 2.6.10.'));
  const line = section.split('\n').find((l) => l.includes('**B2C** ('));
  assert.ok(line, 'в ТЗ 2.6.10 не найдена строка с воронками');
  const tzPipelines = [...line.matchAll(/\*\*([^*]+)\*\* \(([^)]*)\)/g)].map((m) => ({
    name: m[1].trim(),
    stages: m[2].split(';')[0].split('→').map((s) => s.trim()),
    lostMentioned: /провал/i.test(m[2]),
  }));
  assert.equal(tzPipelines.length, 3, 'в ТЗ ожидается три воронки');

  const pipeIns = inserts.find((i) => i.table === `${PFX}np_crm_pipeline`);
  const pipelines = pipeIns.rows.map((r) => Object.fromEntries(pipeIns.cols.map((c, i) => [c, r[i]])));
  const stageRows = inserts.filter((i) => i.table === `${PFX}np_crm_stage`)
    .flatMap((ins) => ins.rows.map((r) => Object.fromEntries(ins.cols.map((c, i) => [c, r[i]]))));

  for (const tp of tzPipelines) {
    const p = pipelines.find((x) => x.name === tp.name);
    assert.ok(p, `в сиде нет воронки «${tp.name}»`);
    const varName = [...seedVars].find(([, v]) => v.table === `${PFX}np_crm_pipeline` && v.value === p.code)?.[0];
    assert.ok(varName, `нет переменной для воронки ${p.code}`);
    const stages = stageRows.filter((s) => s.pipeline_id === varName).sort((a, b) => a.sort - b.sort);
    const open = stages.filter((s) => !s.is_lost);
    // ТЗ 2.6.2 добавляет к маршруту 2.6.10 этап принятия заявки из Telegram.
    const claim = tz.match(/По callback-запросу бот .*?переводит её на этап «([^»]+)»/);
    assert.ok(claim);
    assert.equal(open[1].code, 'in_work');
    const expected = [tp.stages[0], claim[1], ...tp.stages.slice(1)];
    assert.deepEqual(open.map((s) => s.name), expected, `воронка «${tp.name}»: этапы или порядок не совпадают с ТЗ`);
    assert.equal(new Set(stages.map((s) => s.sort)).size, stages.length, `${tp.name}: повтор sort`);
    assert.equal(new Set(stages.map((s) => s.code)).size, stages.length, `${tp.name}: повтор code`);
    const won = stages.filter((s) => s.is_won);
    assert.equal(won.length, 1, `${tp.name}: ровно один выигрышный этап`);
    assert.equal(won[0].name, open.at(-1).name, `${tp.name}: выигрыш — последний этап`);
    const lost = stages.filter((s) => s.is_lost);
    if (tp.lostMentioned) assert.equal(lost.length, 1, `${tp.name}: ТЗ требует провал с причиной`);
    for (const l of lost) assert.ok(l.sort > open.at(-1).sort, `${tp.name}: провал должен идти после всех этапов`);
    for (const s of stages) assert.match(String(s.color), /^#[0-9A-F]{6}$/i, `${tp.name}/${s.name}: цвет`);
  }
  assert.equal(pipelines.length, tzPipelines.length, 'лишние воронки в сиде');
});

test('сид: регионы Москва (213) и Московская область (1), причины провала, без вымышленной бригады', () => {
  const row = (table) => inserts.filter((i) => i.table === `${PFX}np_${table}`)
    .flatMap((ins) => ins.rows.map((r) => Object.fromEntries(ins.cols.map((c, i) => [c, r[i]]))));
  const regions = row('region');
  assert.equal(regions.find((r) => r.name === 'Москва')?.yandex_region_id, 213);
  assert.equal(regions.find((r) => r.name === 'Московская область')?.yandex_region_id, 1);
  assert.equal(row('crm_crew').length, 0);
  assert.ok(row('crm_lost_reason').length >= 5, 'нет причин провала');
});

test('сид: точки 3D-сцены совпадают с examples/ceiling-3d/scene-config.json', () => {
  const scene = JSON.parse(readFileSync(SCENE_PATH, 'utf8'));
  const rows = inserts.filter((i) => i.table === `${PFX}np_ceiling3d_hotspot`)
    .flatMap((ins) => ins.rows.map((r) => Object.fromEntries(ins.cols.map((c, i) => [c, r[i]]))));
  assert.deepEqual(rows.map((r) => r.code), scene.hotspots.map((h) => h.code), 'набор и порядок кодов');
  for (const h of scene.hotspots) {
    const r = rows.find((x) => x.code === h.code);
    assert.equal(r.price_code, h.priceCode, `${h.code}: price_code`);
    assert.equal(r.title, h.title, `${h.code}: title`);
    assert.equal(r.text, h.text, `${h.code}: text`);
    assert.equal(r.target_url, h.url, `${h.code}: url`);
    assert.equal(r.kind, h.kind, `${h.code}: kind`);
    assert.equal(r.host, h.host, `${h.code}: host`);
    assert.equal(r.steps, h.steps.join(','), `${h.code}: steps`);
    assert.equal(r.pos_left, h.left, `${h.code}: left`);
    assert.equal(r.pos_top, h.top, `${h.code}: top`);
    assert.deepEqual(r.copies === null ? undefined : JSON.parse(r.copies), h.copies, `${h.code}: copies`);
  }
});

// ---------------------------------------------------------------------------
// Необязательная проверка на живом сервере
// ---------------------------------------------------------------------------
function which(names) {
  for (const n of names) {
    for (const dir of (process.env.PATH ?? '').split(delimiter)) {
      if (dir && existsSync(join(dir, n))) return join(dir, n);
    }
  }
  return null;
}

const serverBin = which(['mysqld', 'mariadbd']);
const clientBin = which(['mysql', 'mariadb']);

test('живой MySQL/MariaDB: схема и сид применяются дважды с префиксами oc_ и stg_',
  { skip: !(serverBin && clientBin) && 'mysqld/mariadbd или клиент mysql не найдены', timeout: 180_000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'np-schema-'));
    const datadir = join(dir, 'data');
    const socket = join(dir, 'mysql.sock');
    const isMaria = /mariadb/i.test(spawnSync(serverBin, ['--version'], { encoding: 'utf8' }).stdout);
    const userArgs = userInfo().uid === 0 ? ['--user=root'] : [];
    let server;
    try {
      if (isMaria) {
        const installer = which(['mariadb-install-db', 'mysql_install_db']);
        assert.ok(installer, 'нет mariadb-install-db');
        const r = spawnSync(installer, ['--no-defaults', `--datadir=${datadir}`, '--auth-root-authentication-method=normal', '--skip-test-db', ...userArgs], { encoding: 'utf8' });
        assert.equal(r.status, 0, r.stderr);
      } else {
        const r = spawnSync(serverBin, ['--no-defaults', '--initialize-insecure', `--datadir=${datadir}`, ...userArgs], { encoding: 'utf8' });
        assert.equal(r.status, 0, r.stderr);
      }
      server = spawn(serverBin, ['--no-defaults', `--datadir=${datadir}`, `--socket=${socket}`, '--skip-networking',
        `--pid-file=${join(dir, 'mysqld.pid')}`, `--log-error=${join(dir, 'error.log')}`,
        '--character-set-server=utf8mb4', '--collation-server=utf8mb4_unicode_ci',
        '--sql-mode=STRICT_TRANS_TABLES,NO_ZERO_IN_DATE,NO_ZERO_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION',
        ...userArgs], { stdio: 'ignore' });

      const client = (sql, db = []) => spawnSync(clientBin, ['--no-defaults', '-uroot', `--socket=${socket}`, '--default-character-set=utf8mb4', ...db],
        { input: sql, encoding: 'utf8' });
      const deadline = Date.now() + 60_000;
      while (client('SELECT 1').status !== 0) {
        assert.ok(Date.now() < deadline, 'сервер не поднялся за 60 с');
        await new Promise((r) => setTimeout(r, 500));
      }
      assert.equal(client('CREATE DATABASE np_test').status, 0);
      for (const prefix of [PFX, 'stg_']) {
        for (let pass = 1; pass <= 2; pass++) {
          for (const [file, text] of [['schema', schemaRaw], ['seed', seedRaw]]) {
            const r = client(text.replaceAll('`' + PFX, '`' + prefix), ['np_test']);
            assert.equal(r.status, 0, `${prefix} ${file} проход ${pass}: ${r.stderr}`);
          }
        }
      }
      const count = client("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'np_test'", ['-N']);
      assert.equal(Number(count.stdout.trim()), tables.length * 2);
      const stages = client('SELECT COUNT(*) FROM `stg_np_crm_stage`', ['-N', 'np_test']);
      const expected = inserts.filter((i) => i.table === `${PFX}np_crm_stage`).reduce((n, i) => n + i.rows.length, 0);
      assert.equal(Number(stages.stdout.trim()), expected, 'повторный сид не должен дублировать этапы');
    } finally {
      server?.kill('SIGTERM');
      if (server) await new Promise((r) => { server.once('exit', r); setTimeout(r, 15_000); });
      rmSync(dir, { recursive: true, force: true });
    }
  });
