import { readFileSync } from 'node:fs';
import { parseCsv } from '../../../examples/n8n-autoblog/csv.mjs';

const source = new URL('../../../docs/appendix/semantic-core-full.csv', import.meta.url);
const rows = parseCsv(readFileSync(source, 'utf8'));
const groups = new Map();
const phrases = new Set();
const urls = new Set();
const text = value => `CONVERT(X'${Buffer.from(value).toString('hex')}' USING utf8mb4)`;
const number = value => {
  if (!/^\d+$/.test(value) || Number(value) > 4294967295) throw new Error('Invalid keyword frequency');
  return Number(value);
};

for (const row of rows) {
  const { cluster, query, query_type, intent, url, is_main } = row;
  const phrase = query.trim().toLowerCase();
  const key = phrase.replaceAll('ё', 'е');
  if (!phrase || phrases.has(key) || !cluster || !/^\/(?:[a-z0-9-]+\/)*$/.test(url)
    || !['ВЧ', 'СЧ', 'НЧ'].includes(query_type) || intent !== 'коммерческий' || !/^[01]$/.test(is_main)) {
    throw new Error(`Invalid or repeated keyword: ${query}`);
  }
  phrases.add(key);
  if (!groups.has(cluster)) {
    if (urls.has(url)) throw new Error(`Duplicate cluster URL: ${url}`);
    urls.add(url);
    groups.set(cluster, { url, entries: [], demand: 0 });
  }
  const group = groups.get(cluster);
  if (group.url !== url) throw new Error(`Conflicting URLs for ${cluster}`);
  if (is_main === '1') {
    if (group.main || !row.title || !row.h1 || !row.description) throw new Error(`Invalid metadata for ${cluster}`);
    group.main = row;
  }
  group.demand += number(row.freq_exact_ws);
  group.entries.push(`(@cluster_id, ${text(phrase)}, ${text(query_type)}, 'commercial', ${is_main}, ${number(row.freq_exact_ws)}, ${text(row.freq_class_estimate)}, ${number(row.freq_exact_ru)}, ${number(row.freq_base_ru)}, ${number(row.freq_region1_est)}, ${text(row.source)}, ${text(url)})`);
}

const sql = ['START TRANSACTION;'];
for (const [name, { main, entries, demand }] of groups) {
  if (!main) throw new Error(`Missing main keyword for ${name}`);
  // Preserve editor changes, measured positions and entity links on subsequent deployments.
  sql.push(`INSERT INTO \`oc_np_keyword_cluster\` (name, target_url, meta_title, h1, meta_description, demand_exact)
VALUES (${text(name)}, ${text(main.url)}, ${text(main.title)}, ${text(main.h1)}, ${text(main.description)}, ${demand})
ON DUPLICATE KEY UPDATE cluster_id = LAST_INSERT_ID(cluster_id);
SET @cluster_id = LAST_INSERT_ID();
INSERT INTO \`oc_np_keyword\` (cluster_id, phrase, type, intent, is_main, frequency_exact, freq_class, freq_exact_ru, freq_base_ru, freq_region1_est, source, target_url) VALUES
${entries.join(',\n')}
ON DUPLICATE KEY UPDATE keyword_id = keyword_id;`);
}
process.stdout.write([...sql, 'COMMIT;', ''].join('\n'));
