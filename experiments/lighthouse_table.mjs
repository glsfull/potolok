// Таблица по JSON-отчётам Lighthouse (формат experiments/data/lighthouse-production-*.txt).
// Запуск: node experiments/lighthouse_table.mjs /tmp/lh/run1.json /tmp/lh/run2.json /tmp/lh/run3.json
import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('укажите JSON-отчёты Lighthouse');
  process.exit(1);
}
const cats = ['performance', 'accessibility', 'best-practices', 'seo'];
const rows = files.map((f) => {
  const r = JSON.parse(readFileSync(f, 'utf8'));
  const a = r.audits;
  return {
    scores: cats.map((c) => Math.round(r.categories[c].score * 100)),
    lcp: a['largest-contentful-paint'].numericValue / 1000,
    tbt: a['total-blocking-time'].numericValue,
    cls: a['cumulative-layout-shift'].numericValue,
    kib: a['total-byte-weight'].numericValue / 1024,
    failed: Object.values(a).filter((x) => x.score !== null && x.score < 1 && x.scoreDisplayMode === 'binary').map((x) => x.id),
  };
});
const median = (xs) => [...xs].sort((p, q) => p - q)[Math.floor(xs.length / 2)];
const fmt = (s, lcp, tbt, cls, kib) => `${s.join(' | ')} | ${lcp.toFixed(1)} с | ${Math.round(tbt)} мс | ${+cls.toFixed(3)} | ${Math.round(kib)} КиБ`;
console.log('прогон | Performance | Accessibility | Best Practices | SEO | LCP | TBT | CLS | вес');
rows.forEach((r, i) => console.log(`${i + 1} | ${fmt(r.scores, r.lcp, r.tbt, r.cls, r.kib)}`));
console.log(`медиана | ${fmt(cats.map((_, i) => median(rows.map((r) => r.scores[i]))), median(rows.map((r) => r.lcp)),
  median(rows.map((r) => r.tbt)), median(rows.map((r) => r.cls)), median(rows.map((r) => r.kib)))}`);
console.log(`# не пройдено (бинарные аудиты, прогон 1): ${rows[0].failed.join(', ') || 'нет'}`);
