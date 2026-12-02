// Тесты клиентского определения района и метро (site/prototypes/assets/geo.js) — без сети и без DOM.
// Запуск: node --test site/prototypes/tests/geo.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const GEO_PATH = fileURLToPath(new URL('../assets/geo.js', import.meta.url));
const SRC = readFileSync(GEO_PATH, 'utf8');

function load() {
  const ctx = {};
  vm.runInNewContext(SRC, ctx, { filename: 'geo.js' });
  return ctx.NPGeo;
}
const G = load();

const OKRUGS = ['ЦАО', 'САО', 'СВАО', 'ВАО', 'ЮВАО', 'ЮАО', 'ЮЗАО', 'ЗАО', 'СЗАО', 'ЗелАО'];
const STATIONS = [
  { name: 'Люблино', lat: 55.6765, lng: 37.7617, lines: ['Люблинско-Дмитровская'] },
  { name: 'Марьино', lat: 55.6503, lng: 37.7437, lines: ['Люблинско-Дмитровская'] },
  { name: 'Котельники', lat: 55.6743, lng: 37.8582, lines: ['Таганско-Краснопресненская'] },
  { name: 'Охотный Ряд', lat: 55.7571, lng: 37.6157, lines: ['Сокольническая'] },
];

test('geo.js — классический скрипт: выставляет NPGeo с нужным API', () => {
  for (const fn of ['distanceKm', 'parseGeo', 'inBox', 'nearestDistrict', 'isInMoscow', 'nearestStation', 'travelMinutes', 'timezoneGuess', 'describe', 'locate']) {
    assert.equal(typeof G[fn], 'function', fn);
  }
  assert.deepEqual([...G.SHOWROOM], [55.6765, 37.7617]);
  assert.deepEqual({ ...G.MOSCOW_REGION_BBOX }, { minLat: 54.25, maxLat: 56.97, minLng: 35.14, maxLng: 40.21 });
  assert.doesNotMatch(SRC, /^\s*(import|export)\s/m, 'не ES-модуль — страницы открываются по file://');
});

test('в geo.js нет сетевых вызовов и внешних адресов (152-ФЗ, «без зарубежных хостов»)', () => {
  for (const bad of ['http', 'fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'document.', 'ipinfo', 'ip-api']) {
    assert.equal(SRC.includes(bad), false, bad);
  }
  assert.match(SRC, /примерные/, 'в шапке файла сказано, что центроиды приблизительные');
});

test('distanceKm: Люблино → Кремль ≈ 12–13 км; parseGeo', () => {
  const d = G.distanceKm([55.6765, 37.7617], [55.7520, 37.6175]);
  assert.ok(d > 12 && d < 13, String(d));
  assert.equal(G.distanceKm([55.7, 37.6], [55.7, 37.6]), 0);
  assert.deepEqual([...G.parseGeo('55.6765,37.7617')], [55.6765, 37.7617]);
  assert.deepEqual([...G.parseGeo(' 55.65 , 37.74 ')], [55.65, 37.74]);
  for (const bad of ['', '55.6', 'a,b', '55.6,', ',37.7', '55,37,1', '95,37', '55,200', null, undefined, 55.6]) {
    assert.equal(G.parseGeo(bad), null, String(bad));
  }
  assert.equal(G.inBox(55.75, 37.62, G.MOSCOW_REGION_BBOX), true);
  assert.equal(G.inBox(59.94, 30.31, G.MOSCOW_REGION_BBOX), false);
});

test('DISTRICTS: 125 районов старой Москвы во всех 10 округах + поселения НАО/ТАО, имена уникальны, все в bbox', () => {
  const old = G.DISTRICTS.filter((d) => OKRUGS.includes(d[1]));
  assert.equal(old.length, 125);
  assert.ok(G.DISTRICTS.length >= 125);
  for (const ok of OKRUGS) assert.ok(old.some((d) => d[1] === ok), ok);
  const counts = Object.fromEntries(OKRUGS.map((ok) => [ok, old.filter((d) => d[1] === ok).length]));
  assert.deepEqual(counts, { 'ЦАО': 10, 'САО': 16, 'СВАО': 17, 'ВАО': 16, 'ЮВАО': 12, 'ЮАО': 16, 'ЮЗАО': 12, 'ЗАО': 13, 'СЗАО': 8, 'ЗелАО': 5 });
  const nm = G.DISTRICTS.filter((d) => d[1] === 'НАО' || d[1] === 'ТАО');
  assert.equal(nm.length, 20);
  const names = G.DISTRICTS.map((d) => d[0]);
  assert.equal(new Set(names).size, names.length);
  for (const [name, , lat, lng] of G.DISTRICTS) assert.ok(G.inBox(lat, lng, G.MOSCOW_REGION_BBOX), name);
});

test('nearestDistrict: ЮВАО, ЮАО, ЦАО, Зеленоград, Новая Москва', () => {
  const cases = [
    [[55.6765, 37.7617], 'Люблино', 'ЮВАО'],
    [[55.6503, 37.7437], 'Марьино', 'ЮВАО'],
    [[55.6930, 37.7270], 'Печатники', 'ЮВАО'],
    [[55.7050, 37.7820], 'Кузьминки', 'ЮВАО'],
    [[55.7090, 37.7310], 'Текстильщики', 'ЮВАО'],
    [[55.6380, 37.8000], 'Капотня', 'ЮВАО'],
    [[55.6370, 37.7650], 'Братеево', 'ЮАО'],
    [[55.7060, 37.8180], 'Выхино-Жулебино', 'ЮВАО'],
    [[55.6880, 37.8550], 'Выхино-Жулебино', 'ЮВАО'],
    [[55.7650, 37.6050], 'Тверской', 'ЦАО'],
  ];
  for (const [[lat, lng], name, okrug] of cases) {
    const d = G.nearestDistrict(lat, lng);
    assert.ok(d, name);
    assert.equal(d.name, name, `${lat},${lng}`);
    assert.equal(d.okrug, okrug, name);
    assert.ok(d.km >= 0 && d.km < 3, `${name}: ${d.km}`);
  }
  assert.equal(G.nearestDistrict(55.9900, 37.2000).okrug, 'ЗелАО');
  assert.equal(G.nearestDistrict(55.5700, 37.4800).okrug, 'НАО'); // Коммунарка
  assert.equal(G.nearestDistrict(55.676, 37.893), null); // Люберцы — не Москва
  assert.equal(G.nearestDistrict(59.94, 30.31), null);
});

test('isInMoscow: точки у МКАД изнутри — да, города области за МКАД — нет', () => {
  const inside = [[55.5726, 37.6], [55.911, 37.586], [55.7, 37.84], [55.73, 37.37], [55.7520, 37.6175],
    [55.7440, 37.8640], [55.7030, 37.9280], [55.5400, 37.5300], [55.6500, 37.4000], [55.9900, 37.2000], [55.4850, 37.3050]];
  for (const [lat, lng] of inside) assert.equal(G.isInMoscow(lat, lng), true, `${lat},${lng}`);
  const outside = {
    'Химки': [55.889, 37.445], 'Люберцы': [55.676, 37.893], 'Реутов': [55.760, 37.858], 'Мытищи': [55.910, 37.730],
    'Балашиха': [55.796, 37.938], 'Котельники': [55.659, 37.861], 'Дзержинский': [55.630, 37.850], 'Одинцово': [55.678, 37.278],
    'Красногорск': [55.831, 37.330], 'Видное': [55.552, 37.709], 'Долгопрудный': [55.938, 37.512],
    'Санкт-Петербург': [59.94, 30.31],
  };
  for (const [city, [lat, lng]] of Object.entries(outside)) assert.equal(G.isInMoscow(lat, lng), false, city);
});

test('nearestStation и travelMinutes', () => {
  const s = G.nearestStation(55.6780, 37.7600, STATIONS);
  assert.equal(s.name, 'Люблино');
  assert.deepEqual([...s.lines], ['Люблинско-Дмитровская']);
  assert.ok(s.km < 0.3);
  assert.equal(G.nearestStation(55.75, 37.6, []), null);
  assert.equal(G.nearestStation(55.75, 37.6), null);
  assert.equal(G.travelMinutes(55.6765, 37.7617), 20);
  assert.equal(G.travelMinutes(...G.SHOWROOM), 20);
  // центр: dy = 0,0755·111 ≈ 8,4; dx = −0,1442·63 ≈ −9,1 → 15 + 2,5·12,4 ≈ 46 → 45 мин (как в proto.js)
  assert.equal(G.travelMinutes(55.7520, 37.6175), 45);
  for (const [lat, lng] of [[55.9, 37.4], [55.57, 37.6], [56.0, 37.2]]) assert.equal(G.travelMinutes(lat, lng) % 5, 0);
});

test('timezoneGuess', () => {
  assert.equal(G.timezoneGuess('Europe/Moscow'), 'moscow');
  assert.equal(G.timezoneGuess('Asia/Yekaterinburg'), 'other');
  assert.equal(G.timezoneGuess(''), 'unknown');
  assert.equal(G.timezoneGuess(undefined), 'unknown');
});

test('describe(): district / region / far / city / none', () => {
  const d = G.describe({ coords: [55.6780, 37.7600], tz: 'Europe/Moscow', stations: STATIONS });
  assert.equal(d.level, 'district');
  // формулировка заказчика из задачи #9
  assert.match(d.text, /^Вы находитесь в Москве и ваш район — Люблино\./);
  assert.match(d.text, /Ближайшее метро — Люблино \(≈ 0,\d км\)/);
  assert.match(d.text, /Замерщик приедет примерно за 20 мин\./);
  assert.equal(d.district.name, 'Люблино');
  assert.equal(d.station.name, 'Люблино');
  assert.equal(d.minutes, 20);

  const nm = G.describe({ coords: [55.5700, 37.4800], stations: STATIONS });
  assert.equal(nm.level, 'district');
  assert.match(nm.text, /поселение /);

  const r = G.describe({ coords: [55.676, 37.893], tz: 'Europe/Moscow', stations: STATIONS });
  assert.equal(r.level, 'region');
  assert.match(r.text, /Подмосковье/);
  assert.match(r.text, /Ближайшее к вам метро — Котельники \(≈ \d+,\d км\)/);
  assert.match(r.text, /тоже бесплатный/);
  assert.equal(r.district, null);

  const far = G.describe({ coords: [59.94, 30.31], tz: 'Europe/Moscow', stations: STATIONS });
  assert.equal(far.level, 'far');
  assert.match(far.text, /не в Москве/);

  const city = G.describe({ tz: 'Europe/Moscow', stations: STATIONS });
  assert.equal(city.level, 'city');
  assert.match(city.text, /^Вы находитесь в Москве\. Разрешите доступ к геолокации/);

  const none = G.describe({ tz: 'Asia/Yekaterinburg' });
  assert.equal(none.level, 'none');
  assert.match(none.text, /Выберите станцию метро/);
  assert.equal(G.describe().level, 'none');
  assert.equal(G.describe({ coords: null, tz: undefined }).level, 'none');
});

// --- locate(): фейковые navigator, storage и setTimeout — реальная геолокация машины не запрашивается ---
function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}
function fakeTimers() {
  const t = { pending: [], setTimeout: (fn, ms) => { t.pending.push({ fn, ms }); return t.pending.length; }, clearTimeout: (id) => { t.pending[id - 1] = null; } };
  t.fire = () => t.pending.forEach((p) => p && p.fn());
  return t;
}
function nav(impl) {
  const calls = [];
  return { calls, geolocation: { getCurrentPosition: (ok, err, opts) => { calls.push(opts); impl(ok, err); } } };
}
function run(opts) {
  const calls = [];
  G.locate(opts, (coords, status) => calls.push({ coords, status }));
  return calls;
}

test('locate(): успех — координаты и ok, параметры запроса щадящие', () => {
  const t = fakeTimers();
  const n = nav((ok) => ok({ coords: { latitude: 55.6765, longitude: 37.7617 } }));
  const calls = run({ navigator: n, storage: fakeStorage(), setTimeout: t.setTimeout, clearTimeout: t.clearTimeout });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].status, 'ok');
  assert.deepEqual([...calls[0].coords], [55.6765, 37.7617]);
  assert.deepEqual({ ...n.calls[0] }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 });
  assert.equal(t.pending[0] === null || t.pending[0].ms === 9000, true);
  t.fire();
  assert.equal(calls.length, 1, 'запасной таймер не вызывает cb повторно');
});

test('locate(): отказ — denied и флаг np_geo_refused; повторно не спрашиваем', () => {
  const st = fakeStorage();
  const n = nav((ok, err) => err({ code: 1 }));
  const calls = run({ navigator: n, storage: st, setTimeout: fakeTimers().setTimeout });
  assert.deepEqual(calls.map((c) => c.status), ['denied']);
  assert.equal(calls[0].coords, null);
  assert.equal(st.getItem('np_geo_refused'), '1');
  assert.deepEqual([...st.map.keys()], ['np_geo_refused'], 'кроме флага отказа ничего не сохраняем');
  const again = run({ navigator: n, storage: st, setTimeout: fakeTimers().setTimeout });
  assert.deepEqual(again.map((c) => c.status), ['refused-before']);
  assert.equal(n.calls.length, 1, 'getCurrentPosition больше не вызывается');
});

test('locate(): ошибки 2 и 3, нет геолокации, закрытое хранилище', () => {
  assert.deepEqual(run({ navigator: nav((ok, err) => err({ code: 2 })), setTimeout: fakeTimers().setTimeout }).map((c) => c.status), ['unavailable']);
  assert.deepEqual(run({ navigator: nav((ok, err) => err({ code: 3 })), setTimeout: fakeTimers().setTimeout }).map((c) => c.status), ['timeout']);
  assert.deepEqual(run({ navigator: {}, storage: fakeStorage() }).map((c) => c.status), ['unavailable']);
  assert.deepEqual(run({}).map((c) => c.status), ['unavailable']);
  const throwing = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); } };
  assert.deepEqual(run({ navigator: nav((ok, err) => err({ code: 1 })), storage: throwing, setTimeout: fakeTimers().setTimeout }).map((c) => c.status), ['denied']);
});

test('locate(): браузер молчит — запасной таймер (timeout + 1 с) даёт timeout ровно один раз', () => {
  const t = fakeTimers();
  let late;
  const n = nav((ok) => { late = ok; });
  const calls = run({ navigator: n, storage: fakeStorage(), setTimeout: t.setTimeout, timeout: 5000 });
  assert.equal(calls.length, 0);
  assert.equal(n.calls[0].timeout, 5000);
  assert.equal(t.pending[0].ms, 6000);
  t.fire();
  assert.deepEqual(calls.map((c) => c.status), ['timeout']);
  late({ coords: { latitude: 55.7, longitude: 37.6 } });
  t.fire();
  assert.equal(calls.length, 1, 'cb вызывается ровно один раз');
});

test('metro.html: все 450 координат data-geo — в Москве и Московской области, известные ошибки исправлены', () => {
  const html = readFileSync(fileURLToPath(new URL('../metro.html', import.meta.url)), 'utf8');
  const rows = [...html.matchAll(/<li data-geo="([^"]*)">([^<]+)<\/li>/g)].map((m) => ({ geo: m[1], name: m[2], p: G.parseGeo(m[1]) }));
  assert.equal(rows.length, 450);
  const B = G.MOSCOW_REGION_BBOX;
  for (const r of rows) {
    assert.ok(r.p, `${r.name}: не разбирается data-geo="${r.geo}"`);
    assert.ok(G.inBox(r.p[0], r.p[1], B), `${r.name}: ${r.geo} вне bbox`);
    assert.notEqual(r.p[0], r.p[1], `${r.name}: широта = долготе`);
  }
  // значения, которые были ошибочными в appendix/metro-stations.csv (дубли, перепутанные станции)
  for (const bad of ['56.004800,37.290570', '55.931111,37.543611', '55.666801,37.424618', '55.740833,37.660556']) {
    assert.ok(!rows.some((r) => r.geo === bad), `осталось ошибочное значение ${bad}`);
  }
  const at = (name) => rows.filter((r) => r.name === name).map((r) => r.p);
  // Лобня — к северу от Шереметьевской; Лианозово — южнее Физтеха
  for (const p of at('Лобня')) assert.ok(p[0] > 56 && p[1] > 37.45, 'Лобня');
  const fiz = at('Физтех')[0];
  for (const p of at('Лианозово')) assert.ok(p[0] < fiz[0], 'Лианозово южнее Физтеха');
  // Покровское (МЦД-2) — на юге, не копия Покровского-Стрешнева
  const ps = at('Покровское-Стрешнево')[0];
  for (const p of at('Покровское')) assert.ok(p[0] < 55.65 && G.distanceKm(p, ps) > 10, 'Покровское');
});

test('appendix/metro-stations.csv: координаты совпадают с metro.html — ошибки справочника исправлены и в приложении ТЗ', () => {
  const html = readFileSync(fileURLToPath(new URL('../metro.html', import.meta.url)), 'utf8');
  const proto = [...html.matchAll(/<li data-geo="([^"]*)">([^<]+)<\/li>/g)].map((m) => [m[2], m[1]]);
  const csv = readFileSync(fileURLToPath(new URL('../../../docs/appendix/metro-stations.csv', import.meta.url)), 'utf8')
    .trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
  assert.equal(csv.length, proto.length);
  csv.forEach((f, i) => {
    assert.equal(f[5], proto[i][0], `строка ${i + 2}: станция`);
    assert.equal(`${f[6]},${f[7]}`, proto[i][1], `строка ${i + 2}: ${f[5]} (${f[1]})`);
  });
});
