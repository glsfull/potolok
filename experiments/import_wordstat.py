"""Импорт точной частотности Wordstat по региону 1 в полное ядро (ТЗ 2.4.1, шаг 4; флажок F1).

01.12.2026 (задача #9) ядро снято через Wordstat API: замеры лежат в снимке
experiments/data/wordstat-region1.csv.gz, и ядро пересобирает build_semantic_core.py --add-measured
(см. docs/stage-1/semanticheskoe-yadro.md, раздел 10). Этот скрипт остаётся для разового импорта
выгрузки из Key Collector или XMLRiver прямо в CSV ядра — без пересборки; следующая пересборка
из снимков его правки перезапишет. Порядок:

1. Выгрузить список фраз для замера:
     python3 -I experiments/import_wordstat.py export /tmp/ws-phrases.txt
   В файле — по фразе в строке в точном виде Wordstat: "!натяжные !потолки !москва".
   Его загружают в Key Collector (регион «Москва и область», id 1) или в Wordstat API / XMLRiver.

2. Сохранить результат в CSV с двумя столбцами — фраза и точная частотность
   (разделитель «;» или «,», заголовок любой, кавычки и «!» в фразе допускаются) и импортировать:
     python3 -I experiments/import_wordstat.py import /tmp/ws-result.csv
   Скрипт:
     - вписывает freq_exact_ws;
     - пересчитывает query_type и freq_class_estimate по реальной частотности (ВЧ ≥ 1000, СЧ 100–999, НЧ < 100);
     - удаляет фразы с точной частотностью < 5 (2.4.1, шаг 3) и показывает их в сводке;
     - если удалён главный ключ кластера, назначает главным самый частотный оставшийся запрос
       и переносит на него title, h1 и description;
     - печатает фразы, для которых в выгрузке нет цифры (их нужно доснять).
   Флаг --dry-run печатает сводку без записи файла.

После импорта: npm run check:docs, затем обновить отчёт docs/stage-1/semanticheskoe-yadro.md.
"""
import collections
import csv
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
CORE = ROOT / 'docs' / 'appendix' / 'semantic-core-full.csv'
MIN_EXACT = 5
HF, MF = 1000, 100
FREQ_CLASS = {'ВЧ': '>=1000', 'СЧ': '100-999', 'НЧ': '<100'}


def norm(text: str) -> str:
    text = text.lower().replace('ё', 'е').replace('!', ' ').replace('"', ' ')
    text = re.sub(r'[^0-9a-zа-я+\- ]+', ' ', text)
    return re.sub(r'\s+', ' ', text).strip()


def query_type(freq: int) -> str:
    return 'ВЧ' if freq >= HF else 'СЧ' if freq >= MF else 'НЧ'


def exact_form(query: str) -> str:
    return '"' + ' '.join('!' + w for w in query.split()) + '"'


def read_core() -> tuple[list[str], list[dict]]:
    with open(CORE, encoding='utf-8', newline='') as fh:
        reader = csv.DictReader(fh)
        return list(reader.fieldnames or []), list(reader)


def read_wordstat(path: pathlib.Path) -> dict[str, int]:
    text = path.read_text(encoding='utf-8-sig')
    dialect = csv.Sniffer().sniff(text[:4096], delimiters=';,\t')
    freq = {}
    for row in csv.reader(text.splitlines(), dialect):
        if len(row) < 2:
            continue
        value = re.sub(r'\s', '', row[1])
        if not value.isdigit():
            continue  # заголовок или пустая ячейка
        freq[norm(row[0])] = int(value)
    return freq


def apply(rows: list[dict], freq: dict[str, int]) -> dict:
    missing, dropped, kept = [], [], []
    for r in rows:
        f = freq.get(norm(r['query']))
        if f is None:
            missing.append(r['query'])
            kept.append(r)
            continue
        r['freq_exact_ws'] = str(f)
        r['query_type'] = query_type(f)
        r['freq_class_estimate'] = FREQ_CLASS[r['query_type']]
        if f < MIN_EXACT:
            dropped.append(r)
        else:
            kept.append(r)
    # Главный ключ: если его удалили, главным становится самый частотный оставшийся запрос кластера.
    by_cluster = collections.defaultdict(list)
    for r in kept:
        by_cluster[r['cluster']].append(r)
    reassigned, emptied = [], []
    for old in (r for r in dropped if r['is_main'] == '1'):
        rest = by_cluster.get(old['cluster'])
        if not rest:
            emptied.append(old['cluster'])
            continue
        new = max(rest, key=lambda r: (int(r['freq_exact_ws'] or 0), -len(r['query'])))
        new.update(is_main='1', title=old['title'], h1=old['h1'], description=old['description'])
        reassigned.append((old['cluster'], old['query'], new['query']))
    return {'rows': kept, 'missing': missing, 'dropped': dropped, 'reassigned': reassigned, 'emptied': emptied}


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 2 or args[0] not in ('export', 'import'):
        sys.exit(__doc__)
    header, rows = read_core()
    if args[0] == 'export':
        pathlib.Path(args[1]).write_text('\n'.join(exact_form(r['query']) for r in rows) + '\n', encoding='utf-8')
        print(f'{len(rows)} фраз для замера → {args[1]}')
        return
    res = apply(rows, read_wordstat(pathlib.Path(args[1])))
    classes = collections.Counter(r['query_type'] for r in res['rows'])
    print(f"фраз в ядре: {len(res['rows'])} (было {len(rows)}), классы: {dict(classes)}")
    print(f"удалено (точная < {MIN_EXACT}): {len(res['dropped'])}; нет цифры в выгрузке: {len(res['missing'])}")
    for cluster, old, new in res['reassigned']:
        print(f'главный ключ «{cluster}»: «{old}» → «{new}»')
    for cluster in res['emptied']:
        print(f'кластер «{cluster}» остался без запросов — страницу обсудить с заказчиком')
    for q in res['missing'][:30]:
        print(f'  доснять: {q}')
    if len(res['rows']) < 1500:
        print('ВНИМАНИЕ: меньше 1 500 фраз — критерий 2 флажка F1 не выполнен, нужно расширить сбор')
    if '--dry-run' in sys.argv:
        return
    with open(CORE, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=header, lineterminator='\n')
        w.writeheader()
        w.writerows(res['rows'])
    print(f'записано: {CORE.relative_to(ROOT)}')


if __name__ == '__main__':
    main()
