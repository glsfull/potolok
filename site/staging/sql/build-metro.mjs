import { readFileSync } from 'node:fs';
import { parseCsv } from '../../../examples/n8n-autoblog/csv.mjs';
import '../../prototypes/assets/geo.js';

const source = new URL('../../../docs/appendix/metro-stations.csv', import.meta.url);
const stations = parseCsv(readFileSync(source, 'utf8'));
const sqlText = value => `CONVERT(X'${Buffer.from(value, 'utf8').toString('hex')}' USING utf8mb4)`;
const entries = stations.map(row => {
  const { system, line_no, line_name, line_color, order, station, lat, lng } = row;
  if (!['metro', 'mck', 'mcd'].includes(system) || !/^[a-zа0-9]{1,8}$/iu.test(line_no)
    || !/^[0-9]{1,3}$/.test(order) || !/^#[a-f0-9]{6}$/i.test(line_color)
    || !station || !line_name || ![lat, lng].every(value => /^\d{1,3}\.\d{1,6}$/.test(value))) {
    throw new Error(`Invalid metro row: ${line_no} ${station}`);
  }
  const text = [system, line_no, line_name, line_color, station].map(sqlText);
  const minutes = globalThis.NPGeo.travelMinutes(Number(lat), Number(lng));
  return `(${text.join(', ')}, ${order}, ${lat}, ${lng}, ${minutes})`;
});

process.stdout.write(`INSERT INTO \`oc_np_metro_station\`
  (\`system\`, line_no, line_name, line_color, name, sort, lat, lng, travel_min) VALUES
${entries.join(',\n')}
ON DUPLICATE KEY UPDATE line_name = VALUES(line_name), line_color = VALUES(line_color),
  sort = VALUES(sort), lat = VALUES(lat), lng = VALUES(lng), travel_min = COALESCE(travel_min, VALUES(travel_min));
`);
