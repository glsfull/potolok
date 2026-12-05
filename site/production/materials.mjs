#!/usr/bin/env node
// Материалы заказчика из задачи #19. Тот же набор используется витриной и макетами этапа 3.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const works = [
  ['multi', 'Многоуровневые потолки', 4, ['Виды натяжных потолков']],
  ['two-level', 'Двухуровневые потолки с подсветкой', 3, ['Двухуровневые натяжные потолки']],
  ['print', 'Потолки с фотопечатью', 2, ['Виды натяжных потолков']],
  ['color', 'Цветные потолки', 2, ['Виды натяжных потолков']],
  ['fabric', 'Тканевые потолки', 3, ['Тканевые натяжные потолки']],
  ['satin', 'Сатиновые потолки', 3, ['Сатиновые натяжные потолки']],
  ['glossy', 'Глянцевые потолки', 4, ['Глянцевые натяжные потолки']],
  ['matte', 'Матовые потолки', 3, ['Матовые натяжные потолки']],
  ['curtain', 'Потолки с нишей под карниз', 4, ['Дополнительные работы и цены']],
  ['kitchen', 'Потолки на кухне', 2, ['Натяжные потолки на кухню']],
  ['seamless', 'Бесщелевые потолки', 2, ['Бесщелевые натяжные потолки']],
  ['shadow', 'Потолки с теневым профилем', 3, ['Теневые натяжные потолки']],
  ['track', 'Потолки с трековым освещением', 2, ['Освещение для натяжных потолков']],
  ['lines', 'Потолки со световыми линиями', 5, ['Натяжные потолки со световыми линиями', 'Освещение для натяжных потолков']],
  ['floating', 'Парящие потолки', 3, ['Парящие натяжные потолки']],
  ['bathroom', 'Потолки в ванной', 2, ['Натяжные потолки в ванную']],
];

export const msd = [
  ['fire-km4-ideal', 'Сертификат пожарной безопасности КМ4 — IDEAL (до 27.03.2027)'],
  ['fire-km3-evo-prestige', 'Сертификат пожарной безопасности КМ3 — EVO и PRESTIGE (до 27.03.2027)'],
  ['test-ideal', 'Протокол испытаний плёнки MSD IDEAL HOME — IDEAL'],
  ['test-evo-prestige', 'Протокол испытаний плёнки MSD IDEAL HOME — EVO и PRESTIGE'],
  ['fire-declaration-archive', 'Декларация пожарной безопасности — Standard, Classic, Premium, Evolution (срок истёк 16.02.2026)'],
];

function photo(imagePath, slug, label, n) {
  const file = `${imagePath}works/${slug}-${n}`;
  return `<li><a href="${file}.webp"><img src="${file}-480.webp" width="480" height="360" alt="${label} — фото ${n}" loading="lazy" decoding="async"></a></li>`;
}

export function gallery(imagePath, groups = works, storefront = false) {
  return groups.map(([slug, label, count, pages]) => {
    const pictures = Array.from({ length: count }, (_, i) => photo(imagePath, slug, label, i + 1));
    const open = slug === 'multi' ? ' open' : '{% if work_heading is defined %} open{% endif %}';
    const details = `<details class="np-works-group"${storefront ? open : ''}>
  <summary>${label} <span>(${count})</span></summary>
  <ul class="np-works-grid">
    ${pictures.join('\n    ')}
  </ul>
</details>`;
    return storefront
      ? `{% if work_heading is not defined or work_heading in ${JSON.stringify(pages)} %}\n${details}\n{% endif %}`
      : details;
  }).join('\n');
}

export function worksPreview(imagePath) {
  const slugs = ['two-level', 'kitchen', 'shadow', 'lines'];
  return `<ul class="np-works-grid">\n  ${slugs.map(slug =>
    photo(imagePath, slug, works.find(([id]) => id === slug)[1], 1)).join('\n  ')}\n</ul>`;
}

export function certificates(imagePath) {
  const link = ([slug, label]) => `<a href="${imagePath}msd/${slug}.pdf">${label} (PDF)</a>`;
  const archive = msd.at(-1);
  return `<ul class="np-msd">
  ${msd.slice(0, -1).map(item => `<li>${link(item)}</li>`).join('\n  ')}
</ul>
<details class="np-msd-archive">
  <summary>Архив документов</summary>
  <p>${link(archive)}</p>
</details>`;
}

export function buildThemeMaterials() {
  const imagePath = 'catalog/view/theme/potolki/image/';
  const headings = [...new Set(works.flatMap(([, , , pages]) => pages))];
  return {
    'works.twig': gallery(imagePath, works, true),
    'related_works.twig': `{% if heading_title in ${JSON.stringify(headings)} %}
<section class="np-related-works">
  <h2>Наши работы</h2>
  {% include 'potolki/template/np/works.twig' with {work_heading: heading_title} %}
</section>
{% endif %}`,
    'msd.twig': certificates(imagePath),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [name, markup] of Object.entries(buildThemeMaterials())) {
    const file = new URL(`../staging/theme/potolki/template/np/${name}`, import.meta.url);
    const generated = `{# Собрано site/production/materials.mjs. #}\n${markup}\n`;
    if (process.argv.includes('--check')) {
      if (readFileSync(file, 'utf8') !== generated) {
        console.error(`Устарел шаблон ${name}. Запустите node site/production/materials.mjs.`);
        process.exitCode = 1;
      }
    } else {
      writeFileSync(file, generated);
    }
  }
}
