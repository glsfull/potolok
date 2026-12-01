// Тесты заглушки natyazhnyye-potolki.ru.
// 1) PHP-юнит-тесты (site/stub/tests/unit.php).
// 2) Интеграция: встроенный сервер `php -S` с временным конфигом и поддельным
//    Telegram Bot API — проверяем страницы, 404, robots и весь путь заявки.
// Если php не установлен, тесты пропускаются (на хостинге Beget PHP 8 есть).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createServer as createNetServer } from 'node:net';
import { mkdtempSync, writeFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const stubDir = join(here, '..');
const hasPhp = spawnSync('php', ['-v'], { stdio: 'ignore' }).status === 0;
const skip = hasPhp ? false : 'php не установлен';

test('PHP-юнит-тесты заглушки', { skip, timeout: 30_000 }, () => {
  const r = spawnSync('php', [join(here, 'unit.php')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /ошибок: 0/);
});

const freePort = () => new Promise((resolve, reject) => {
  const srv = createNetServer();
  srv.unref();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => {
    const { port } = srv.address();
    srv.close(() => resolve(port));
  });
});

let php;
let telegram;
let base;
let work;
const tgMessages = [];

before(async () => {
  if (!hasPhp) return;
  work = mkdtempSync(join(tmpdir(), 'np-stub-it-'));

  telegram = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      tgMessages.push({ url: req.url, fields: Object.fromEntries(new URLSearchParams(body)) });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((r) => telegram.listen(0, '127.0.0.1', r));

  const config = {
    base_url: 'https://natyazhnyye-potolki.ru/',
    secret: 'ab'.repeat(32),
    company: {
      name: 'Натяжные потолки', domain: 'Natyazhnyye-potolki.ru', phone: '+74950000000', email: 'info@example.test',
      address: 'Москва, ул. Люблинская, д. 141', street: 'ул. Люблинская, д. 141', postal_code: '', hours: 'Ежедневно с 9:00 до 21:00',
      opens: '09:00', closes: '21:00', telegram: '', whatsapp: '', max: '', yandex_maps: '', price_from: '337',
      price_note: 'матовое полотно MSD', legal_name: '', inn: '', ogrn: '',
    },
    yandex: { metrika_id: '', verification: '' },
    leads: { enabled: true, consent_version: '2026-12-01', rate_limit: { per_10_min: 3, per_day: 20 }, min_fill_seconds: 0 },
    db: { dsn: '', user: '', password: '' },
    telegram: {
      enabled: true, bot_token: '123:TEST', chat_ids: ['-1001'], full_data: true, rkn_cross_border_notified: false,
      api_base: `http://127.0.0.1:${telegram.address().port}`,
    },
    mail: { enabled: false, to: [], from: 'no-reply@example.test' },
    storage_dir: join(work, 'storage'),
  };
  const json = JSON.stringify(config).replaceAll('\\', '\\\\').replaceAll("'", "\\'");
  const configPath = join(work, 'config.php');
  writeFileSync(configPath, `<?php return json_decode('${json}', true, 512, JSON_THROW_ON_ERROR);\n`);

  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  php = spawn('php', ['-S', `127.0.0.1:${port}`, '-t', join(stubDir, 'public_html')], {
    env: { ...process.env, NP_STUB_CONFIG: configPath },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      await fetch(`${base}/robots.txt`);
      break;
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
});

after(() => {
  php?.kill();
  telegram?.close();
  if (work) rmSync(work, { recursive: true, force: true });
});

const get = (path, init) => fetch(base + path, { redirect: 'manual', ...init });

async function formToken() {
  const html = await (await get('/')).text();
  const m = html.match(/name="token" value="([^"]+)"/);
  assert.ok(m, 'на главной есть токен формы');
  return m[1];
}

const lead = async (fields, headers = {}) => get('/lead.php', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
  body: new URLSearchParams(fields).toString(),
});

test('страницы заглушки отвечают 200 и содержат обязательные элементы', { skip, timeout: 30_000 }, async () => {
  const res = await get('/');
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<h1>Натяжные потолки в&nbsp;Москве/);
  assert.match(html, /<link rel="canonical" href="https:\/\/natyazhnyye-potolki\.ru\/">/);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /от&nbsp;337&nbsp;₽\/м²/);
  assert.match(html, /href="tel:\+74950000000"/);
  assert.doesNotMatch(html, /mc\.yandex\.ru\/metrika/, 'Метрика не грузится без номера счётчика и согласия');
  for (const path of ['/politika-konfidencialnosti/', '/soglasie-na-obrabotku-personalnyh-dannyh/', '/politika-cookie/', '/spasibo/']) {
    assert.equal((await get(path)).status, 200, path);
  }
  const thanks = await (await get('/spasibo/')).text();
  assert.match(thanks, /noindex/);
  assert.match(thanks, /Смотрите на&nbsp;жизнь выше/);
});

test('неизвестный адрес — 404, robots.txt и sitemap.xml на месте', { skip, timeout: 30_000 }, async () => {
  const res = await get('/net-takoy-stranicy/');
  assert.equal(res.status, 404);
  assert.match(await res.text(), /noindex/);
  const robots = await (await get('/robots.txt')).text();
  assert.match(robots, /Disallow: \/spasibo\//);
  assert.match(robots, /Sitemap: https:\/\/natyazhnyye-potolki\.ru\/sitemap\.xml/);
  const sitemap = await (await get('/sitemap.xml')).text();
  assert.equal((sitemap.match(/<loc>/g) || []).length, 4);
});

test('заявка: JSON-ответ, сохранение и Telegram с маской телефона', { skip, timeout: 30_000 }, async () => {
  tgMessages.length = 0;
  const token = await formToken();
  const res = await lead(
    { name: 'Анна', phone: '+7 (916) 123-45-67', comment: '2 комнаты', consent: '1', token, page_url: '/', utm_source: 'yandex' },
    { Accept: 'application/json', Origin: base },
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.match(body.id, /^file-/);

  assert.equal(tgMessages.length, 1);
  assert.equal(tgMessages[0].url, '/bot123:TEST/sendMessage');
  assert.equal(tgMessages[0].fields.chat_id, '-1001');
  assert.match(tgMessages[0].fields.text, /\+7 \(916\) \*\*\*-\*\*-67/);
  assert.doesNotMatch(tgMessages[0].fields.text, /123-45-67/);

  const leadsDir = join(work, 'storage', 'leads');
  const rows = readdirSync(leadsDir).flatMap((f) => readFileSync(join(leadsDir, f), 'utf8').trim().split('\n')).map((l) => JSON.parse(l));
  const row = rows.find((r) => r.id === body.id);
  assert.equal(row.phone, '+79161234567');
  assert.equal(row.consent_version, '2026-12-01');
  assert.equal(JSON.parse(row.meta).utm_source, 'yandex');
});

test('заявка без JavaScript: 303 на /spasibo/', { skip, timeout: 30_000 }, async () => {
  const token = await formToken();
  const res = await lead({ name: 'Иван', phone: '84951234567', consent: '1', token });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/spasibo/');
});

test('заявка: ошибки полей, чужой Origin, GET и поддельный токен', { skip, timeout: 30_000 }, async () => {
  const token = await formToken();
  const invalid = await lead({ name: 'А', phone: '123', token }, { Accept: 'application/json' });
  assert.equal(invalid.status, 422);
  assert.deepEqual(Object.keys((await invalid.json()).errors), ['name', 'phone', 'consent']);

  const invalidHtml = await lead({ name: 'А', phone: '123', token });
  assert.equal(invalidHtml.status, 422);
  assert.match(await invalidHtml.text(), /Проверьте номер/);

  const foreign = await lead({ name: 'Анна', phone: '9161234567', consent: '1', token }, { Accept: 'application/json', Origin: 'https://evil.example' });
  assert.equal(foreign.status, 403);

  assert.equal((await get('/lead.php')).status, 405);

  const forged = await lead({ name: 'Анна', phone: '9161234568', consent: '1', token: '1800000000.' + '0'.repeat(64) }, { Accept: 'application/json' });
  assert.equal(forged.status, 400);
});
