// Проверка якорей в ссылках Markdown docs/stage-3 (GitHub-слаги): node experiments/check_md_anchors.mjs [файлы...]
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
const files = process.argv.slice(2).length ? process.argv.slice(2) : ['docs/stage-3/README.md', 'docs/stage-3/protokol-F3.md', 'docs/stage-3/proverka-tz.md', 'docs/stage-3/mikrokopirajting.md', 'docs/stage-3/yuzabiliti-test.md'];
const slug = (h) => h.trim().toLowerCase().replace(/[`*_~]/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
const anchorsOf = (f) => {
  const seen = new Map();
  return new Set([...readFileSync(f, 'utf8').matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => { const s = slug(m[1]); const n = seen.get(s) ?? 0; seen.set(s, n + 1); return n ? `${s}-${n}` : s; }));
};
let bad = 0;
for (const f of files) {
  for (const [, path, anchor] of readFileSync(f, 'utf8').matchAll(/\]\(([^)\s#]*)#([^)\s]+)\)/g)) {
    if (/^[a-z]+:/i.test(path) || /\.(html|mjs|js|json)$/.test(path)) continue;
    const target = path ? resolve(dirname(f), path) : resolve(f);
    if (!anchorsOf(target).has(decodeURIComponent(anchor))) { bad++; console.log(`${f}: нет якоря ${path}#${anchor}`); }
  }
}
console.log(bad ? `ОШИБОК: ${bad}` : 'OK: все якоря найдены');
process.exit(bad ? 1 : 0);
