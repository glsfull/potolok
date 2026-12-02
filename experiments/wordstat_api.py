"""Замер точной частотности фраз через Wordstat API (Yandex Search API v2, AI Studio / Yandex Cloud).

Задача #9: заказчик создал API-ключ в AI Studio (каталог cloud-glsfull/default) вместо доступа к почте.
Скрипт снимает частотность по списку фраз в точном виде Wordstat ("!натяжные !потолки") и пишет CSV,
который понимает experiments/import_wordstat.py.

    export YC_API_KEY=...            # секретный ключ; в репозиторий не попадает
    export YC_FOLDER_ID=b1g...       # идентификатор каталога Yandex Cloud
    python3 -I experiments/import_wordstat.py export /tmp/ws-phrases.txt
    python3 -I experiments/wordstat_api.py /tmp/ws-phrases.txt /tmp/ws-result.csv [--region 1] [--rps 2]
    python3 -I experiments/import_wordstat.py import /tmp/ws-result.csv

Метод — POST https://searchapi.api.cloud.yandex.net/v2/wordstat/topRequests, заголовок
`Authorization: Api-Key <ключ>`. Частотность фразы с операторами — поле totalCount ответа
(число показов за последние 30 дней). Регион 1 — «Москва и область» (дерево регионов: getRegionsTree).

Режим --top (сбор новых фраз, 2.4.1, шаг 1): по каждой маске из входного файла (без операторов,
«натяжной потолок кухня») сохраняются все фразы из блока «Что искали со словом» (results, до 2 000)
с их базовой частотностью — CSV `seed;phrase;count_ws`. Эти фразы build_semantic_core.py берёт
как дополнительный источник; их точную частотность затем снимают обычным режимом.

    python3 -I experiments/wordstat_api.py --top /tmp/ws-seeds.txt /tmp/ws-top.csv

Скрипт докачивает: фразы (маски), которые уже есть в выходном CSV, повторно не запрашиваются.
Цена (Yandex Cloud, с 18.05.2026): 20 ₽ за 1 000 запросов topRequests.
Ошибки 429 и 5xx — повтор с паузой 2, 4, 8, 16, 32 с.
"""
import argparse
import csv
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request

URL = 'https://searchapi.api.cloud.yandex.net/v2/wordstat/topRequests'


def request_count(phrase: str, region: str, key: str, folder: str) -> int:
    return int(request_top(phrase, region, key, folder, 1).get('totalCount', 0))


def request_top(phrase: str, region: str, key: str, folder: str, num: int) -> dict:
    body = json.dumps({
        'phrase': phrase,
        'numPhrases': str(num),
        'regions': [region],
        'devices': ['DEVICE_ALL'],
        'folderId': folder,
    }).encode('utf-8')
    delay = 2
    for attempt in range(6):
        req = urllib.request.Request(URL, data=body, method='POST', headers={
            'Authorization': f'Api-Key {key}',
            'Content-Type': 'application/json',
        })
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as err:
            if err.code == 429 or err.code >= 500:
                if attempt == 5:
                    raise
                time.sleep(delay)
                delay *= 2
                continue
            detail = err.read().decode('utf-8', 'replace')[:300]
            raise RuntimeError(f'HTTP {err.code} для «{phrase}»: {detail}') from err
        except (urllib.error.URLError, TimeoutError):
            if attempt == 5:
                raise
            time.sleep(delay)
            delay *= 2
    raise RuntimeError('недостижимо')


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('phrases', type=pathlib.Path)
    ap.add_argument('out', type=pathlib.Path)
    ap.add_argument('--region', default='1')
    ap.add_argument('--rps', type=float, default=2.0)
    ap.add_argument('--top', action='store_true', help='собрать фразы «Что искали со словом» по маскам')
    args = ap.parse_args()

    key = os.environ.get('YC_API_KEY', '').strip()
    folder = os.environ.get('YC_FOLDER_ID', '').strip()
    if not key or not folder:
        print('задайте YC_API_KEY и YC_FOLDER_ID', file=sys.stderr)
        return 2

    phrases = [p.strip() for p in args.phrases.read_text(encoding='utf-8').splitlines() if p.strip()]
    done = set()
    if args.out.exists():
        with open(args.out, encoding='utf-8', newline='') as fh:
            for row in csv.reader(fh, delimiter=';'):
                if len(row) == (3 if args.top else 2) and row[-1].isdigit():
                    done.add(row[0])
    new_file = not args.out.exists()
    pause = 1.0 / args.rps if args.rps > 0 else 0
    with open(args.out, 'a', encoding='utf-8', newline='') as fh:
        writer = csv.writer(fh, delimiter=';')
        if new_file:
            writer.writerow(['seed', 'phrase', 'count_ws'] if args.top else ['phrase', 'freq_exact_ws'])
        todo = [p for p in phrases if p not in done]
        print(f'фраз: {len(phrases)}, уже снято: {len(phrases) - len(todo)}, осталось: {len(todo)}', flush=True)
        for i, phrase in enumerate(todo, 1):
            started = time.monotonic()
            if args.top:
                data = request_top(phrase, args.region, key, folder, 2000)
                rows = [(phrase, r['phrase'], int(r.get('count', 0))) for r in data.get('results', [])]
                # Маска без результатов тоже записывается (count_ws = totalCount), чтобы не запрашивать её снова.
                writer.writerows(rows or [(phrase, phrase, int(data.get('totalCount', 0)))])
            else:
                writer.writerow([phrase, request_count(phrase, args.region, key, folder)])
            fh.flush()
            if i % 100 == 0 or i == len(todo):
                print(f'{i}/{len(todo)}', flush=True)
            left = pause - (time.monotonic() - started)
            if left > 0:
                time.sleep(left)
    return 0


if __name__ == '__main__':
    sys.exit(main())
