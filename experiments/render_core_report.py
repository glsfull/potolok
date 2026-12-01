"""Отчёт по семантическому ядру этапа 1: docs/stage-1/semanticheskoe-yadro.md.

Все числа берутся из docs/stage-1/yadro-otchet.json и CSV ядра, которые собирает
experiments/build_semantic_core.py, — поэтому текст не расходится с файлами (это проверяет
scripts/check-docs.mjs).

Запуск: python3 -I experiments/render_core_report.py
"""
import collections
import csv
import gzip
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPORT = ROOT / 'docs' / 'stage-1' / 'yadro-otchet.json'
FULL = ROOT / 'docs' / 'appendix' / 'semantic-core-full.csv'
BLOG = ROOT / 'docs' / 'appendix' / 'semantic-core-blog.csv'
OUT = ROOT / 'docs' / 'stage-1' / 'semanticheskoe-yadro.md'
WS_EXACT = ROOT / 'experiments' / 'data' / 'wordstat-region1.csv.gz'
REQUEST_PRICE = 0.02     # ₽ за запрос topRequests (20 ₽ за 1 000, Yandex Cloud с 18.05.2026)

CATEGORY_NAMES = {
    'vybor-potolka': 'Выбор потолка', 'osveshchenie': 'Освещение', 'uhod-i-remont': 'Уход и ремонт',
    'montazh': 'Монтаж', 'dizayn-i-idei': 'Дизайн и идеи', 'ceny-i-smeta': 'Цены и смета',
}
# Что делать со страницами карты, у которых по оценке нет спроса ≥ 5 в месяц.
NO_DEMAND_ADVICE = {
    '/uslugi/zamer/': 'оставить: страница конверсии (бесплатный замер), трафик — из меню и с других страниц',
    '/pomeshcheniya/v-novostroyku/': 'оставить: у заказчика это частый случай (Q11), хотя по замеру Wordstat фраз со спросом ≥ 5 нет',
    '/rayony/': 'оставить хаб районов: локальный спрос мал, страницы работают на Яндекс Бизнес и доверие',
    '/dlya-biznesa/': 'оставить: B2B-продажи идут не из поиска, а по прямым обращениям (Q2)',
    '/metro/': 'оставить: требование заказчика (Q2), страница не продвигается по ядру',
    '/faq/': 'оставить: служебный хаб ответов, запросы уходят в блог',
}


def fmt(n: int) -> str:
    return f'{n:,}'.replace(',', ' ')


def table(header: list[str], rows: list[list]) -> list[str]:
    out = ['| ' + ' | '.join(header) + ' |', '|' + '---|' * len(header)]
    out += ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows]
    return out


def freq(row: dict) -> int:
    """Частотность в регионе 1: замер Wordstat, если он есть, иначе оценка."""
    return int(row['freq_exact_ws']) if row['freq_exact_ws'] != '' else int(row['freq_region1_est'])


def advice(url: str) -> str:
    for prefix, text in NO_DEMAND_ADVICE.items():
        if url.startswith(prefix):
            return text
    if url.startswith('/portfolio/'):
        return 'оставить: карточка кейса, продвигается внутренними ссылками, а не ядром'
    return 'обсудить с заказчиком'


def main() -> None:
    r = json.loads(REPORT.read_text(encoding='utf-8'))
    with open(FULL, encoding='utf-8', newline='') as fh:
        full = list(csv.DictReader(fh))
    with open(BLOG, encoding='utf-8', newline='') as fh:
        blog = list(csv.DictReader(fh))
    n, nc, ni = len(full), r['core_clusters'], len(blog)
    cls = r['classes']
    share_pct = int(r['region_share'] * 100)
    ws = r['wordstat']
    with gzip.open(WS_EXACT, 'rt', encoding='utf-8', newline='') as fh:
        measured = [int(row[1]) for row in list(csv.reader(fh, delimiter=';'))[1:] if row]
    measured_ok = sum(c >= 5 for c in measured)
    requests = len(measured) + ws['top_seeds']
    demand = sum(freq(x) for x in full)
    n_measured = sum(x['freq_exact_ws'] != '' for x in full)
    all_measured = n_measured == n
    both = [x for x in full if x['freq_exact_ws'] != '']
    est_sum, ws_sum = sum(int(x['freq_region1_est']) for x in both), sum(int(x['freq_exact_ws']) for x in both)
    enough = n >= 1500
    lines = [
        '# Семантическое ядро: отчёт этапа 1',
        '',
        '**Дата:** 01.12.2026. **Основание:** задача [#7](https://github.com/glsfull/potolok/issues/7) — '
        '«Пробуй собрать ядро самостоятельно». **Методика:** ТЗ [2.4.1](../TZ.md#241-методика-сбора-ядра), '
        'формат — [2.12.1](../TZ.md#2121-шаблон-семантического-ядра).',
        '',
        '## 1. Итог',
        '',
        f'- **Коммерческое ядро: {fmt(n)} фраз в {nc} кластерах** — '
        f'[`semantic-core-full.csv`](../appendix/semantic-core-full.csv). '
        + (f'У всех фраз точная частотность Wordstat по региону 1 (Москва и область) — столбец `freq_exact_ws`. '
           if all_measured else
           f'Точная частотность Wordstat по региону 1 снята у {fmt(n_measured)} фраз, у остальных — оценка. ') +
        f'Классы: ВЧ — {cls.get("ВЧ", 0)}, СЧ — {cls.get("СЧ", 0)}, НЧ — {fmt(cls.get("НЧ", 0))}. '
        f'Суммарный спрос — {fmt(demand)} показов в месяц.',
        f'- **{ni} информационных фраз** для блога — [`semantic-core-blog.csv`](../appendix/semantic-core-blog.csv). '
        f'{r["info_total"] - r["info_unmatched_phrases"]} из них привязаны к {r["info_matched_topics"]} темам '
        'из [`blog-topics.csv`](../appendix/blog-topics.csv), остальные — запас новых тем. Частотность — оценка: '
        'блог в критерий 2 не входит, замер отложен до плана контента.',
        f'- **Гео-резерв: {r["geo_reserve"]} фраз** по {len(r["geo_reserve_places"])} городам Подмосковья — '
        '[`semantic-core-geo-reserve.csv`](../appendix/semantic-core-geo-reserve.csv). '
        'В ядро не входят: своих страниц у этих городов в карте 2.3.3 нет. Это кандидаты в новые гео-страницы (раздел 7).',
        f'- Из {fmt(r["raw_rows"])} сырых строк ({fmt(r["raw_unique"])} уникальных фраз) после чистки осталось '
        f'{fmt(n + ni)} фраз (раздел 4).',
        f'- Из 171 фразы черновика ядра спросом подтверждены {r["draft_queries_confirmed"]}.',
        '',
        '**Что это закрывает и что нет.** Критерий 2 флажка F1 — «ядро ≥ 1 500 фраз после чистки с точной '
        'частотностью Wordstat по региону 1».',
        '',
        ('- ✅ **Точная частотность по региону 1 снята** через Wordstat API (Yandex Search API v2) по ключу '
         'заказчика из задачи [#9](https://github.com/glsfull/potolok/issues/9). ' if all_measured else
         f'- 🟡 **Точная частотность снята у {fmt(n_measured)} из {fmt(n)} фраз** (раздел 3). ') +
        f'Замерено {fmt(len(measured))} фраз, частотность ≥ 5 у {fmt(measured_ok)} из них (раздел 3).',
        ('- ✅ Объём ≥ 1 500 фраз после чистки.' if enough else
         f'- ⛔ **Объём: {fmt(n)} фраз, меньше 1 500.** Оценка «доля Москвы — четверть России» завысила спрос: '
         f'по тем же фразам замер дал {round(ws_sum * 100 / est_sum)}% от оценки, а у многих НЧ-фраз реальная '
         'частотность в регионе 1 меньше 5. Фразы с частотностью < 5 по методике 2.4.1 удаляются, поэтому '
         'добрать объём честно можно только новыми страницами или снижением порога (раздел 9).'),
        '- ⛔ **Кластеризация по топ-10 выдачи** (критерий 3) не выполнена. Без платного сервиса (Топвизор, '
        'XMLRiver) выдачу Яндекса не снять. Пока фразы разнесены по URL карты 2.3.3 маркерами (раздел 5). '
        'Правило «один кластер — один URL» соблюдено и проверяется автоматически.',
        '',
        '## 2. Источники и метод',
        '',
    ]
    lines += table(['Шаг 2.4.1', 'Как сделано'], [
        ['1. Маркеры', '81 маркер по карте 2.3.3 (типы, помещения, услуги, освещение, цены, B2B, районы) — '
                       '`SEEDS` в [`collect_semantic_core.py`](../../experiments/collect_semantic_core.py)'],
        ['2. Расширение', 'Bukvarix (база Wordstat): до 5 000 фраз на маркер с базовой и точной частотностью. '
                          'Плюс запросы, по которым видны 7 конкурентов из [`konkurenty.md`](konkurenty.md) '
                          '(Bukvarix /site/ вместо Keys.so). Плюс Wordstat по региону 1, блок «Что искали со словом»: '
                          f'{ws["top_seeds"]} масок, {fmt(ws["top_rows"])} строк'],
        ['3. Чистка', 'Дубли и перестановки слов; нецелевые; чужие бренды; другие города (справочник hh.ru: '
                      'Россия, Беларусь, Казахстан, Украина); точная частотность в регионе 1 < 5'],
        ['4. Частотности и классы', 'Точная частотность Wordstat «"!слово !слово"» по региону 1 — '
                                    '[`wordstat_api.py`](../../experiments/wordstat_api.py). Замеряются все коммерческие '
                                    'фразы, у которых верхняя граница (точная по России или базовая по региону 1) ≥ 5. '
                                    'Пороги Q7: ВЧ ≥ 1 000, СЧ 100–999, НЧ < 100'],
        ['5. Кластеризация', 'По маркерам URL карты 2.3.3 (временно, вместо топ-10). Информационные фразы — '
                             'в блог по рубрикам; ключи тем блога в коммерческое ядро не попадают'],
        ['6. Распределение', 'Один кластер — один URL. Главный ключ — ключ черновика, если он подтверждён спросом, '
                             'иначе самая частотная фраза кластера. Title, H1 и description — из черновика'],
    ])
    lines += [
        '',
        'В запросы к Bukvarix и hh.ru уходили только общие фразы про натяжные потолки и домены конкурентов — '
        'никаких данных заказчика. В Wordstat API — те же фразы и маски. Ключ API в репозиторий не попадает. '
        'Сырые ответы сжаты в снимки '
        '[`semantic-core-raw.csv.gz`](../../experiments/data/semantic-core-raw.csv.gz), '
        '[`wordstat-top-region1.csv.gz`](../../experiments/data/wordstat-top-region1.csv.gz) и '
        '[`wordstat-region1.csv.gz`](../../experiments/data/wordstat-region1.csv.gz). '
        'Ядро пересобирается из них без сети, результат совпадает побайтно.',
        '',
        '## 3. Замер Wordstat и сравнение с оценкой',
        '',
        f'До замера частотность в регионе 1 оценивалась как точная по России × {r["region_share"]} '
        '(для фраз со словом «Москва» и гео-страниц — × 1). По этой оценке в ядро проходило:',
        '',
    ]
    lines += table(['Доля региона 1', 'Фраз в коммерческом ядре (оценка)'],
                   [[f'{int(float(k) * 100)}%' + (' (было принято)' if float(k) == r['region_share'] else ''), fmt(v)]
                    for k, v in r['core_by_share'].items()])
    lines += [
        '',
        f'**Замер.** Через Wordstat API снята точная частотность {fmt(len(measured))} фраз по региону 1 '
        f'(Москва и область, 30 дней). Частотность ≥ 5 — у {fmt(measured_ok)}, они и составили ядро'
        + ('.' if all_measured else f' вместе с {fmt(n - n_measured)} фразами без замера.') +
        f' По фразам ядра замер дал {fmt(ws_sum)} показов против {fmt(est_sum)} по оценке '
        f'({round(ws_sum * 100 / est_sum)}%). Оценка ошибалась в обе стороны: у частотных фраз доля Москвы '
        'бывает больше четверти, а длинные НЧ-фразы в регионе 1 часто не набирают и 5 показов.',
        '',
        f'**Стоимость.** {fmt(requests)} запросов к API ({fmt(len(measured))} замеров и {ws["top_seeds"]} масок «Что искали со словом») — '
        f'около {fmt(round(requests * REQUEST_PRICE))} ₽ по тарифу 20 ₽ за 1 000 запросов. Повторный замер '
        'нужен раз в 6–12 месяцев или перед этапом 7 (наполнение).',
        '',
        f'Пороги классов не сдвигались. НЧ — {round(cls.get("НЧ", 0) * 100 / n)}% фраз, это больше 70% '
        '(условие пересмотра порогов из решения по Q7). Предложение — оставить пороги: при спросе в регионе 1 '
        'ВЧ-фраз всего несколько, и снижение порогов перенесёт в СЧ фразы, которые не тянут отдельный кластер.',
        '',
        '## 4. Чистка',
        '',
    ]
    rows = []
    for reason, count in r['excluded'].items():
        ex = '; '.join(r['excluded_examples'].get(reason, [])[:3])
        rows.append([reason, fmt(count), ex])
    lines += table(['Причина', 'Фраз', 'Примеры'], rows)
    lines += [
        '',
        f'Кроме того, {fmt(r["dropped_permutations"])} фраз — перестановки слов («потолок натяжной москва» = '
        '«натяжной потолок москва»). Из каждой группы осталась одна фраза: из черновика, если она там есть, '
        'иначе самая частотная.',
        '',
        'Другие города с наибольшим числом вычищенных фраз: ' +
        ', '.join(f'{c} ({v})' for c, v in list(r['other_cities_top'].items())[:12]) + '.',
        '',
        '**Ручная проверка.** Фразы, которые не подошли ни к одной странице карты и не являются общими '
        '(«натяжные потолки москва», «купить натяжной потолок»), в ядро не включены. Это в основном мелкие '
        'бренды и названия фирм. Самые частотные из них:',
        '',
        '> ' + '; '.join(r['unrecognized_top'][:30]),
        '',
        f'## 5. Кластеры ({nc})',
        '',
        'По убыванию спроса. Спрос — сумма частотностей Wordstat по фразам кластера в месяц (регион 1); '
        'в скобках у главного ключа — его частотность.',
        '',
    ]
    rows = []
    for c in sorted(r['clusters'], key=lambda c: (-c['demand_region1'], c['url'])):
        rows.append([f'`{c["url"]}`', c['cluster'], c['phrases'], fmt(c['demand_region1']),
                     f'{c["main"]} ({fmt(c["main_region1"])})', f'{c["ВЧ"]} / {c["СЧ"]} / {c["НЧ"]}'])
    lines += table(['URL', 'Кластер', 'Фраз', 'Спрос', 'Главный ключ', 'ВЧ / СЧ / НЧ'], rows)
    lines += [
        '',
        f'**Почему {nc} кластеров, а не 80–150, как в оценке 2.4.1.** В карте 2.3.3 — 79 коммерческих '
        f'страниц. У {len(r["pages_without_demand"])} из них нет ни одной фразы со спросом ≥ 5 в регионе 1 (раздел 6). '
        'Новые кластеры сверх карты не создавались: каждый новый URL — это решение заказчика (критерий 4 F1). '
        'Кандидаты в новые страницы — гео-страницы Подмосковья (раздел 7) и темы из ручной проверки. После '
        'кластеризации по топ-10 крупные кластеры («Светильники», «Виды», «Цены») могут разделиться.',
        '',
        '**Главные ключи, которые предлагается сменить** (ключ черновика не набрал спроса ≥ 5 или его '
        'нет в базе):',
        '',
    ]
    lines += table(['URL', 'Было в черновике', 'Предлагается'],
                   [[f'`{m["url"]}`', m['draft'], m['proposed']] for m in r['main_changes']])
    lines += [
        '',
        'Title, H1 и description пока остались из черновика. Их переписывают под новый главный ключ, '
        'когда заказчик утвердит карту страниц.',
        '',
        '## 6. Страницы карты без спроса',
        '',
    ]
    lines += table(['URL', 'Предложение'], [[f'`{u}`', advice(u)] for u in r['pages_without_demand']])
    lines += [
        '',
        'Ни одну страницу не предлагается удалять: они нужны для конверсии, B2B и локального доверия. '
        'Но продвигать их по ядру не нужно. Окончательное решение — при утверждении карты страниц '
        '([`karta-stranic.md`](karta-stranic.md)).',
        '',
        '## 7. Гео-резерв: города Подмосковья',
        '',
        'Своих страниц у этих городов нет, поэтому их фразы в ядро не вошли. Самые востребованные:',
        '',
    ]
    places = sorted(r['geo_reserve_places'].items(), key=lambda x: -x[1]['freq_exact_ru'])[:15]
    lines += table(['Город', 'Фраз', 'Точная частотность (Россия)'],
                   [[k.split(': ', 1)[1], v['phrases'], fmt(v['freq_exact_ru'])] for k, v in places])
    lines += [
        '',
        'Предложение — в [`karta-stranic.md`](karta-stranic.md): на этапе 2 решить, нужны ли гео-страницы для '
        'крупных городов Подмосковья (по одной на город, с реальными работами — не дорвеи).',
        '',
        f'## 8. Информационные запросы ({ni})',
        '',
    ]
    by_cat = collections.Counter(x['category'] for x in blog)
    matched = collections.Counter(x['category'] for x in blog if x['blog_topic'])
    lines += table(['Рубрика блога', 'Фраз', 'Из них привязаны к темам'],
                   [[f'{CATEGORY_NAMES.get(c, c)} (`/blog/{c}/`)', v, matched[c]] for c, v in by_cat.most_common()])
    unmatched = sorted((x for x in blog if not x['blog_topic']), key=lambda x: -int(x['freq_region1_est']))[:15]
    lines += [
        '',
        'Самые частотные фразы без темы — кандидаты в новые темы блога (в скобках — оценка частотности):',
        '',
        '> ' + '; '.join(f'{x["query"]} ({x["freq_region1_est"]})' for x in unmatched),
        '',
        '## 9. Что заблокировано и как закрыть',
        '',
    ]
    blocked = []
    if not enough:
        blocked.append(['Объём ≥ 1 500 фраз (критерий 2 F1)',
                        f'Реальный спрос в регионе 1 по страницам карты 2.3.3 — {fmt(n)} фраз с частотностью ≥ 5',
                        'Решение заказчика, одно из трёх: (а) принять ядро по факту замера — критерий 1 500 был '
                        'оценкой ТЗ 2.4.1, а не требованием рынка; (б) добавить в карту гео-страницы Подмосковья '
                        '(раздел 7) и снять их фразы; (в) снизить порог «< 5» до «< 3» — противоречит 2.4.1'])
    if not all_measured:
        blocked.append(['Замер оставшихся фраз', f'{fmt(n - n_measured)} фраз без замера',
                        '`build_semantic_core.py --export-unmeasured` → `wordstat_api.py` → `--add-measured`'])
    blocked += [
        ['Кластеризация по топ-10 (критерий 3 F1)', 'Нужен платный съём выдачи Яндекса (Топвизор или XMLRiver); '
         'стоимость зависит от тарифа и согласуется до запуска', 'Заказчик согласует расход; кластеризация с порогом 4 общих URL, '
         'затем сверка с этим разбиением'],
        ['Видимость конкурентов (критерий 5 F1)', 'Нет доступа к Keys.so (Q25)',
         'Пока — данные Bukvarix в [`konkurenty.md`](konkurenty.md#видимость-в-поиске-bukvarix)'],
    ]
    lines += table(['Что', 'Почему заблокировано', 'Как закрыть'], blocked)
    lines += [
        '',
        '## 10. Как пересобрать',
        '',
        '```bash',
        'python3 experiments/collect_semantic_core.py /tmp/dl-core      # сырые данные Bukvarix (≈ 1 ч из-за лимитов API)',
        'export YC_API_KEY=... YC_FOLDER_ID=...                         # ключ Wordstat API — только в окружении',
        'python3 -I experiments/wordstat_api.py --top /tmp/ws-seeds.txt /tmp/ws-top.csv   # «Что искали со словом»',
        'python3 -I experiments/build_semantic_core.py --add-top /tmp/ws-top.csv --export-unmeasured /tmp/ws-todo.txt',
        'python3 -I experiments/wordstat_api.py /tmp/ws-todo.txt /tmp/ws-exact.csv        # точная частотность',
        'python3 -I experiments/build_semantic_core.py --add-measured /tmp/ws-exact.csv   # ядро с замером',
        'python3 -I experiments/build_semantic_core.py                  # или из снимков в репозитории, без сети',
        'python3 -I experiments/render_core_report.py                   # этот отчёт',
        'npm run check:docs                                             # проверки формата 2.12.1',
        '```',
        '',
    ]
    OUT.write_text('\n'.join(lines), encoding='utf-8')
    print(f'{OUT.relative_to(ROOT)}: {n} фраз, {nc} кластеров, {ni} информационных')


if __name__ == '__main__':
    main()
