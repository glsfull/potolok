// Проверка якорей в ссылках вида file.md#якорь (правила GitHub) для указанных файлов.
//   node experiments/check_md_anchors.mjs docs/stage-2/*.md site/production/README.md README.md
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
const slug = (h) => h.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
const heads = (f) => new Set(readFileSync(f, 'utf8').split('\n').filter((l) => /^#{1,6} /.test(l)).map((l) => slug(l.replace(/^#+ /, ''))));
let bad = 0;
for (const f of process.argv.slice(2)) {
  for (const [, path, a] of readFileSync(f, 'utf8').matchAll(/\]\(([^)#\s]*\.md)?#([^)\s]+)\)/g)) {
    const target = path ? resolve(dirname(f), path) : f;
    if (!heads(target).has(decodeURIComponent(a))) { console.log(`${f}: нет #${a} в ${target}`); bad++; }
  }
}
console.log(bad ? `ошибок: ${bad}` : 'якоря OK'); process.exitCode = bad ? 1 : 0;
