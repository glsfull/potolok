import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import '../../prototypes/assets/geo.js';

const library = fileURLToPath(new URL('../ocstore/system/library/np/metrostation.php', import.meta.url));
const csv = readFileSync(new URL('../../../docs/appendix/metro-stations.csv', import.meta.url), 'utf8');
const header = csv.split('\n')[0] + '\n';
const station = 'metro,1,Линия,#123456,1,"Станция, новая",55.6,37.7\n';

function importStations(input) {
  const php = `
    require $argv[1];
    try {
      echo json_encode(Np\\MetroStation::parseCsv(stream_get_contents(STDIN)), JSON_THROW_ON_ERROR);
    } catch (InvalidArgumentException $exception) {
      fwrite(STDERR, $exception->getMessage());
      exit(1);
    }
  `;
  return spawnSync('php', ['-r', php, library], { input, encoding: 'utf8' });
}

test('imports every appendix station with the prototype travel estimate', () => {
  const result = importStations(csv);
  assert.equal(result.status, 0, result.stderr);
  const rows = JSON.parse(result.stdout);
  assert.equal(rows.length, 450);
  assert.equal(new Set(rows.map(({ system, line_no }) => `${system}/${line_no}`)).size, 21);
  for (const { travel_min, lat, lng } of rows) {
    assert.equal(travel_min, globalThis.NPGeo.travelMinutes(Number(lat), Number(lng)));
  }
});

test('reads CSV with a UTF-8 BOM, quoted fields and CRLF', () => {
  const result = importStations('\uFEFF' + (header + station).replaceAll('\n', '\r\n'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout)[0].name, 'Станция, новая');
});

test('rejects invalid coordinates, duplicate identities and invalid uploads as a whole', () => {
  for (const [input, error] of [
    [header + station + station.replace('55.6', '95.6'), /Строка 3.*координаты/],
    [header + station + station.toLowerCase(), /повторяется в строке 3/],
    [station, /заголовки/],
    [header, /хотя бы одну/],
    [' '.repeat(262145), /256 КБ/],
  ]) {
    const result = importStations(input);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, error);
    assert.equal(result.stdout, '');
  }
});
