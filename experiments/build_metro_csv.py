#!/usr/bin/env python3
"""Generate docs/appendix/metro-stations.csv (TZ section 2.12.5) from the public
hh.ru metro directory.

Usage (the downloaded JSON is untrusted data, so run Python in isolated mode):

    mkdir -p /tmp/dl-metro && curl -sL https://api.hh.ru/metro/1 -o /tmp/dl-metro/metro.json
    python3 -I experiments/build_metro_csv.py /tmp/dl-metro/metro.json

The directory covers metro, MCC and MCD lines. Official line numbers and the
"system" column come from the LINES table below (the source has no official
numbers). The legacy "Каховская" line is skipped: since 2023 its three stations
belong to the Big Circle Line (БКЛ) and are already listed there.
At stage 1 the list is checked against the official scheme on mosmetro.ru
(acceptance criterion S13).
"""
import csv
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'docs' / 'appendix' / 'metro-stations.csv'

# source name -> (official number, system, display name)
LINES = {
    'Сокольническая': ('1', 'metro', 'Сокольническая'),
    'Замоскворецкая': ('2', 'metro', 'Замоскворецкая'),
    'Арбатско-Покровская': ('3', 'metro', 'Арбатско-Покровская'),
    'Филевская': ('4', 'metro', 'Филёвская'),
    'Кольцевая': ('5', 'metro', 'Кольцевая'),
    'Калужско-Рижская': ('6', 'metro', 'Калужско-Рижская'),
    'Таганско-Краснопресненская': ('7', 'metro', 'Таганско-Краснопресненская'),
    'Калининская': ('8', 'metro', 'Калининская'),
    'Солнцевская': ('8А', 'metro', 'Солнцевская'),
    'Серпуховско-Тимирязевская': ('9', 'metro', 'Серпуховско-Тимирязевская'),
    'Люблинско-Дмитровская': ('10', 'metro', 'Люблинско-Дмитровская'),
    'Большая кольцевая линия': ('11', 'metro', 'Большая кольцевая линия'),
    'Бутовская': ('12', 'metro', 'Бутовская'),
    'МЦК': ('14', 'mck', 'Московское центральное кольцо'),
    'Некрасовская': ('15', 'metro', 'Некрасовская'),
    'Троицкая': ('16', 'metro', 'Троицкая'),
    'Рублёво-Архангельская': ('17', 'metro', 'Рублёво-Архангельская'),
    'МЦД-1': ('D1', 'mcd', 'МЦД-1 Белорусско-Савёловский'),
    'МЦД-2': ('D2', 'mcd', 'МЦД-2 Курско-Рижский'),
    'МЦД-3': ('D3', 'mcd', 'МЦД-3 Ленинградско-Казанский'),
    'МЦД-4': ('D4', 'mcd', 'МЦД-4 Калужско-Нижегородский'),
}
SKIP = {'Каховская'}
SYSTEM_ORDER = {'metro': 0, 'mck': 1, 'mcd': 2}
HEADER = ['system', 'line_no', 'line_name', 'line_color', 'order', 'station', 'lat', 'lng']


def line_key(no):
    """Sort 1, 2, ..., 8, 8А, 9, ..., 17, D1..D4 in the official order."""
    digits = ''.join(ch for ch in no if ch.isdigit())
    return (int(digits) if digits else 0, no)


def build(src):
    data = json.loads(pathlib.Path(src).read_text(encoding='utf-8'))
    rows = []
    seen_lines = set()
    for line in data['lines']:
        name = line['name'].strip()
        if name in SKIP:
            continue
        if name not in LINES:
            raise SystemExit(f'Неизвестная линия «{name}»: добавьте её в LINES')
        no, system, title = LINES[name]
        seen_lines.add(name)
        for st in sorted(line['stations'], key=lambda s: s['order']):
            rows.append({
                'system': system, 'line_no': no, 'line_name': title,
                'line_color': '#' + line['hex_color'].strip().upper(),
                'order': st['order'] + 1, 'station': st['name'].strip(),
                'lat': f"{st['lat']:.6f}", 'lng': f"{st['lng']:.6f}",
            })
    missing = set(LINES) - seen_lines
    if missing:
        raise SystemExit(f'В источнике нет линий: {sorted(missing)}')
    rows.sort(key=lambda r: (SYSTEM_ORDER[r['system']], line_key(r['line_no']), r['order']))
    return rows


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    rows = build(sys.argv[1])
    with OUT.open('w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=HEADER, lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
    names = {r['station'] for r in rows}
    by_system = {s: sum(1 for r in rows if r['system'] == s) for s in SYSTEM_ORDER}
    print(f'{OUT.relative_to(ROOT)}: {len(rows)} строк, {len(names)} уникальных названий, '
          f'{len({r["line_no"] for r in rows})} линий, по системам {by_system}')


if __name__ == '__main__':
    main()
