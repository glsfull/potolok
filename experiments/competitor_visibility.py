#!/usr/bin/env python3
"""Видимость конкурентов в Яндексе по данным Bukvarix /v1/site/ (замена Keys.so, критерий 5 F1).

Вход — CSV, которые collect_semantic_core.py кладёт в <download>/site/<домен>.csv
(колонки Bukvarix: ключевое слово; результатов; слов; символов; частотность;
"!частотность"; позиция в выдаче Яндекса). Запускать с -I, файлы — недоверенные данные:

    python3 -I experiments/competitor_visibility.py snapshot /tmp/dl-core/site
    python3 -I experiments/competitor_visibility.py report

snapshot — сжимает нужные колонки в experiments/data/competitor-visibility.csv.gz
(домен, фраза, точная частотность по России, позиция). report — печатает таблицы
Markdown для docs/stage-1/konkurenty.md из снимка, без сети.
"""
import csv
import gzip
import io
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SNAPSHOT = ROOT / 'experiments' / 'data' / 'competitor-visibility.csv.gz'
CORE = ROOT / 'docs' / 'appendix' / 'semantic-core-full.csv'
DOMAINS = ['master-bobr.ru', 'potolkoff.ru', 'potolki.group', 'potolki-nova.ru',
           'potolkimoskvy.ru', 'yanispotolok.ru', 'ecos-potolki.ru']
# Брендовые запросы конкурентов: в сравнении видимости их не учитываем.
# Целые слова: «нова» не должна ловить «новостройку».
BRAND = re.compile(r'(?<!\w)(бобр\w*|бобер\w*|потолкофф|potolkoff|нова|nova|групп|group|янис\w*|экос\w*|ecos)(?!\w)')


def snapshot(src: Path) -> None:
    rows = []
    for domain in DOMAINS:
        f = src / f'{domain}.csv'
        if not f.is_file():
            continue
        text = f.read_text(encoding='utf-8-sig', errors='replace')
        reader = csv.reader(io.StringIO(text), delimiter=';')
        next(reader, None)
        for r in reader:
            if len(r) < 7:
                continue
            phrase = r[0].strip().lower()
            try:
                exact, pos = int(r[5]), int(r[6])
            except ValueError:
                continue
            if phrase and 1 <= pos <= 100:
                rows.append((domain, phrase, exact, pos))
    rows.sort()
    SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
    with gzip.GzipFile(SNAPSHOT, 'wb', mtime=0) as gz:
        with io.TextIOWrapper(gz, encoding='utf-8', newline='') as fh:
            w = csv.writer(fh, lineterminator='\n')
            w.writerow(['domain', 'phrase', 'freq_exact_ru', 'position'])
            w.writerows(rows)
    print(f'{SNAPSHOT.relative_to(ROOT)}: {len(rows)} строк')


def fmt(n: int) -> str:
    return f'{n:,}'.replace(',', ' ')


def report() -> None:
    core = {}
    with CORE.open(encoding='utf-8') as fh:
        for r in csv.DictReader(fh):
            core[r['query']] = r['url']
    by_domain = {d: [] for d in DOMAINS}
    with gzip.open(SNAPSHOT, 'rt', encoding='utf-8') as fh:
        for r in csv.DictReader(fh):
            by_domain[r['domain']].append((r['phrase'], int(r['freq_exact_ru']), int(r['position'])))

    print('| Сайт | Запросов в базе | Из них в топ-3 | В топ-10 | Спрос запросов в топ-10* | Фраз нашего ядра в топ-10 | Брендовых в топ-10 |')
    print('|---|---|---|---|---|---|---|')
    top_lines = []
    for d in DOMAINS:
        rows = by_domain[d]
        if not rows:
            print(f'| {d} | 0 | — | — | — | — | — |')
            continue
        top3 = [r for r in rows if r[2] <= 3]
        top10 = [r for r in rows if r[2] <= 10]
        brand = [r for r in top10 if BRAND.search(r[0])]
        nonbrand = [r for r in top10 if r not in brand]
        demand = sum(r[1] for r in nonbrand)
        in_core = sum(1 for r in nonbrand if r[0] in core)
        print(f'| {d} | {fmt(len(rows))} | {fmt(len(top3))} | {fmt(len(top10))} | {fmt(demand)} | {fmt(in_core)} | {fmt(len(brand))} |')
        best = sorted(nonbrand, key=lambda r: (-r[1], r[2], r[0]))[:5]
        top_lines.append(f'| {d} | ' + '; '.join(f'{p} ({fmt(f)}, поз. {pos})' for p, f, pos in best) + ' |')
    print()
    print('| Сайт | Самые частотные небрендовые запросы в топ-10 (точная частотность по России, позиция) |')
    print('|---|---|')
    for line in top_lines:
        print(line)

    # Какие наши URL конкуренты закрывают лучше всего: фразы ядра в топ-10 у ≥ 1 конкурента.
    url_hits = {}
    for d in DOMAINS:
        for p, f, pos in by_domain[d]:
            if pos <= 10 and p in core:
                url_hits.setdefault(core[p], set()).add(d)
    print()
    print('| URL нашей карты | Сколько конкурентов в топ-10 по его фразам |')
    print('|---|---|')
    for url, ds in sorted(url_hits.items(), key=lambda kv: (-len(kv[1]), kv[0]))[:12]:
        print(f'| `{url}` | {len(ds)} ({", ".join(sorted(ds))}) |')


if __name__ == '__main__':
    if len(sys.argv) >= 3 and sys.argv[1] == 'snapshot':
        snapshot(Path(sys.argv[2]))
    elif len(sys.argv) == 2 and sys.argv[1] == 'report':
        report()
    else:
        sys.exit(__doc__)
