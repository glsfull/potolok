#!/usr/bin/env python3
"""Карта страниц на утверждение (критерий 4 F1): docs/stage-1/karta-stranic.md.

Берёт список страниц из ТЗ 2.3.3 и спрос по кластерам из полного ядра
(docs/appendix/semantic-core-full.csv), гео-резерв — из semantic-core-geo-reserve.csv.
Сеть не нужна:  python3 -I experiments/build_page_map.py
"""
import csv
import re
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TZ = ROOT / 'docs' / 'TZ.md'
CORE = ROOT / 'docs' / 'appendix' / 'semantic-core-full.csv'
GEO = ROOT / 'docs' / 'appendix' / 'semantic-core-geo-reserve.csv'
OUT = ROOT / 'docs' / 'stage-1' / 'karta-stranic.md'

# Страницы, которые не продвигаются по ядру, и почему (см. semanticheskoe-yadro.md, раздел 6).
NO_CORE_REASON = [
    (r'^/uslugi/zamer/$', 'страница конверсии: трафик из меню и с других страниц'),
    (r'^/portfolio/.+/$', 'карточка кейса: продвигается внутренними ссылками'),
    (r'^/rayony/', 'локальное доверие и Яндекс Бизнес; создаётся при ≥ 3 объектах в районе'),
    (r'^/dlya-biznesa/', 'B2B-продажи идут по прямым обращениям (Q2)'),
    (r'^/metro/$', 'требование заказчика (Q2), не продвигается по ядру'),
    (r'^/faq/$', 'хаб ответов, запросы уходят в блог'),
    (r'^/akcii/.+/$', 'карточка акции: живёт до даты окончания, ссылки — с /akcii/'),
    (r'^/blog/', 'продвигается темами блога (2.12.2), не ядром'),
    (r'^/(politika|soglasie|polzovatelskoe)', 'юридическая страница, закрыта от продвижения'),
    (r'^/(karta-sayta|spasibo|rekvizity)/$', 'служебная страница'),
    (r'^/pomeshcheniya/v-novostroyku/$', 'частый случай у заказчика (Q11); по замеру Wordstat фраз со спросом ≥ 5 нет'),
]


def fmt(n: int) -> str:
    return f'{n:,}'.replace(',', ' ')


def tz_pages():
    lines = TZ.read_text(encoding='utf-8').splitlines()
    start = next(i for i, l in enumerate(lines) if l.startswith('### 2.3.3.'))
    end = next(i for i, l in enumerate(lines) if i > start and l.startswith('### '))
    section = 'Главная и коммерческие хабы'
    pages = []
    for line in lines[start:end]:
        m = re.match(r'^\*\*(.+?)\*\*', line)
        if m and line.strip().endswith(('**', ')')) and '|' not in line:
            section = re.sub(r'\s*\(.*$', '', m.group(1))
            continue
        m = re.match(r'^\| (\d+) \| (.+?) \| (`/.*?)(?: \| .*)?\|$', line)
        if m:
            # В одной строке ТЗ бывает несколько адресов; пояснения после « — » отбрасываем.
            urls = re.findall(r'`(/[^`]*)`', m.group(3).split(' — ')[0])
            for url in urls:
                pages.append((int(m.group(1)), m.group(2), url, section))
    return pages


def plural(n: int, one: str, few: str, many: str) -> str:
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


def main() -> None:
    clusters = defaultdict(lambda: {'n': 0, 'demand': 0, 'main': '', 'main_f': 0, 'cls': defaultdict(int)})
    with CORE.open(encoding='utf-8') as fh:
        for r in csv.DictReader(fh):
            c = clusters[r['url']]
            c['n'] += 1
            # Замер Wordstat по региону 1 (freq_exact_ws), а если его нет — оценка.
            f = int(r['freq_exact_ws'] or r['freq_region1_est'] or 0)
            c['demand'] += f
            c['cls'][r['query_type']] += 1
            if r['is_main'] == '1':
                c['main'], c['main_f'] = r['query'], f
    geo = defaultdict(lambda: [0, 0])
    with GEO.open(encoding='utf-8') as fh:
        rows = list(csv.DictReader(fh))
    for r in rows:
        city = r['place'][:1].upper() + r['place'][1:]
        geo[city][0] += 1
        geo[city][1] += int(r['freq_exact_ru'] or 0)

    pages = tz_pages()
    in_core = [p for p in pages if p[2] in clusters]
    out_core = [p for p in pages if p[2] not in clusters]
    total_core_pages = len({p[2] for p in in_core})

    o = []
    w = o.append
    w('# Этап 1. Карта страниц на утверждение')
    w('')
    w('**Дата:** 01.12.2026. **Основание:** задача [#7](https://github.com/glsfull/potolok/issues/7) — «карты страниц с утверждением»; критерий 4 флажка F1 — «карта страниц утверждена заказчиком» (ТЗ 2.7.3).')
    w('')
    w('**Как читать.** Это карта ТЗ [2.3.3](../TZ.md#233-список-страниц-с-url) с данными [полного ядра](semanticheskoe-yadro.md): сколько фраз и спроса пришлось на каждую страницу. Спрос — сумма точных частотностей Wordstat по Москве и области в месяц: замер по API 01.12.2026 (задача [#9](https://github.com/glsfull/potolok/issues/9), см. ядро, раздел 3).')
    w('')
    w('Файл собирает [`build_page_map.py`](../../experiments/build_page_map.py) из ТЗ и ядра; руками правится только раздел 5 «Решение заказчика».')
    w('')
    w('## 1. Итог')
    w('')
    w(f'- В карте ТЗ — {len(pages)} {plural(len(pages), "адрес", "адреса", "адресов")} страниц и шаблонов страниц. **{total_core_pages} из них продвигаются по ядру**: у каждой свой кластер, один кластер — один URL.')
    w(f'- {len(out_core)} {plural(len(out_core), "страница не продвигается", "страницы не продвигаются", "страниц не продвигаются")} по ядру, но нужны сайту: конверсия, B2B, доверие, юридические и служебные. Удалять ничего не предлагается.')
    w('- Новые страницы, которых нет в карте ТЗ, исполнитель **не добавляет без решения заказчика**. Кандидаты — гео-страницы городов Подмосковья (раздел 4).')
    w('- Главные ключи 11 страниц предлагается сменить на фразы со спросом — список в [ядре, раздел 5](semanticheskoe-yadro.md#5-кластеры-59).')
    w('')
    w('## 2. Страницы, которые продвигаются по ядру')
    w('')
    w('| № | Раздел | Страница | URL | Фраз | Спрос в месяц | ВЧ / СЧ / НЧ | Главный ключ |')
    w('|---|---|---|---|---|---|---|---|')
    for num, name, url, section in sorted(in_core, key=lambda p: (-clusters[p[2]]['demand'], p[0])):
        c = clusters[url]
        cls = f"{c['cls']['ВЧ']} / {c['cls']['СЧ']} / {c['cls']['НЧ']}"
        w(f"| {num} | {section} | {name} | `{url}` | {c['n']} | {fmt(c['demand'])} | {cls} | {c['main']} ({fmt(c['main_f'])}) |")
    w('')
    w('## 3. Страницы без кластера в ядре')
    w('')
    w('Эти страницы остаются в карте, но не получают фраз из ядра. Title и H1 для них пишутся под пользу, а не под запрос.')
    w('')
    w('| № | Раздел | Страница | URL | Почему остаётся |')
    w('|---|---|---|---|---|')
    for num, name, url, section in sorted(out_core, key=lambda p: p[0]):
        reason = next((r for pat, r in NO_CORE_REASON if re.search(pat, url)), 'по замеру Wordstat нет фраз со спросом ≥ 5; нужна для навигации и полноты раздела')
        w(f'| {num} | {section} | {name} | `{url}` | {reason} |')
    w('')
    w('## 4. Предложение: новые гео-страницы Подмосковья')
    w('')
    w('В гео-резерве ядра — города, у которых нет своей страницы. Самые востребованные (точная частотность Wordstat по России, сумма по фразам города):')
    w('')
    w('| Город | Фраз | Спрос по России |')
    w('|---|---|---|')
    for city, (n, f) in sorted(geo.items(), key=lambda kv: (-kv[1][1], kv[0]))[:10]:
        w(f'| {city} | {n} | {fmt(f)} |')
    w('')
    w('**Предложение исполнителя.** Не создавать эти страницы на запуске. Гео-страница без реальных объектов — риск фильтра Яндекса за дорвеи (ТЗ 2.3.3, 2.10). Вернуться к вопросу через 3 месяца после запуска: если в городе набралось ≥ 3 объекта портфолио и отзывы, добавить страницу `/rayony/{город}/` по правилам 2.3.3. Фразы для неё уже лежат в [`semantic-core-geo-reserve.csv`](../appendix/semantic-core-geo-reserve.csv).')
    w('')
    w('## 5. Решение заказчика')
    w('')
    w('Отметьте вариант и напишите ответ в задаче на GitHub (или подпишите протокол F1). Срок — 2 рабочих дня (Q10).')
    w('')
    w('| № | Вопрос | Предложение исполнителя | Решение заказчика |')
    w('|---|---|---|---|')
    w(f'| 1 | Утвердить {total_core_pages} продвигаемых страниц (раздел 2) | Утвердить | ☐ да ☐ нет, изменить: … |')
    w(f'| 2 | Оставить {len(out_core)} страниц без кластера (раздел 3) | Оставить все | ☐ да ☐ убрать: … |')
    w('| 3 | Сменить главные ключи 11 страниц на фразы со спросом | Сменить | ☐ да ☐ нет |')
    w('| 4 | Гео-страницы Подмосковья (раздел 4) | Не делать на запуске, вернуться через 3 месяца | ☐ да ☐ сделать сразу для: … |')
    w('| 5 | Районы рядом с офисом (`/rayony/…`) | Создавать страницу района только при ≥ 3 объектах в нём | ☐ да ☐ нет |')
    w('')
    w('**Статус: ждёт утверждения заказчиком.** До ответа критерий 4 флажка F1 не выполнен.')
    w('')
    OUT.write_text('\n'.join(o), encoding='utf-8')
    print(f'{OUT.relative_to(ROOT)}: {len(in_core)} продвигаемых, {len(out_core)} без кластера')


if __name__ == '__main__':
    main()
