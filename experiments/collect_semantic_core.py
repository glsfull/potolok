"""Сбор сырых фраз для семантического ядра (этап 1, критерий 2 флажка F1).

Источники (без ключей и аккаунтов заказчика):
  1. Bukvarix, бесплатный API /v1/keywords/: фразы из базы Wordstat по маркерам
     2.4.1 (шаг 1) с базовой и точной «!» частотностью (вся Россия).
  2. Bukvarix /v1/site/: запросы, по которым конкуренты из konkurenty.md видны в Яндексе
     (замена Keys.so до выдачи доступа, Q25).
  3. Справочник городов api.hh.ru/areas/{113,16,40,5} (Россия и соседние страны) — чтобы вычистить
     другие города (2.4.1, шаг 3).

В запросы уходят только общие фразы про натяжные потолки и домены конкурентов —
никаких данных заказчика. Ответы сохраняются как есть, повторный запуск докачивает
только недостающие файлы.

Запуск: python3 experiments/collect_semantic_core.py /tmp/dl-core
Дальше: python3 -I experiments/build_semantic_core.py /tmp/dl-core
"""
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BUKVARIX = 'http://api.bukvarix.com/v1/{kind}/?q={q}&api_key=free&num={num}&format=csv'
HH_AREAS = 'https://api.hh.ru/areas/{id}'
# 113 — Россия; 16, 40, 5 — Беларусь, Казахстан, Украина (их города тоже часто встречаются во фразах).
HH_COUNTRIES = (113, 16, 40, 5)
USER_AGENT = 'Mozilla/5.0 (compatible; keyword-research-script)'
DELAY = 6  # бесплатный ключ Bukvarix отвечает 429 примерно после 10 быстрых запросов
WAIT_429 = 90

# Маркеры по карте страниц 2.3.3: типы, помещения, услуги, освещение, цена, бизнес, гео.
SEEDS = [
    'натяжные потолки', 'натяжные потолки москва', 'натяжные потолки цена',
    'стоимость натяжного потолка', 'натяжные потолки под ключ',
    'установка натяжных потолков', 'монтаж натяжных потолков', 'натяжные потолки недорого',
    'натяжные потолки с установкой', 'заказать натяжной потолок', 'купить натяжной потолок',
    'калькулятор натяжных потолков', 'натяжные потолки фото', 'натяжные потолки отзывы',
    'натяжные потолки акция', 'натяжные потолки рассрочка', 'натяжные потолки гарантия',
    'виды натяжных потолков', 'матовый натяжной потолок', 'глянцевый натяжной потолок',
    'сатиновый натяжной потолок', 'тканевый натяжной потолок', 'двухуровневый натяжной потолок',
    'многоуровневый натяжной потолок', 'парящий потолок', 'натяжной потолок с подсветкой',
    'теневой натяжной потолок', 'теневой потолок', 'бесщелевой потолок', 'световые линии потолок',
    'звездное небо потолок', 'фотопечать потолок',
    'цветной натяжной потолок', 'черный натяжной потолок', 'белый натяжной потолок',
    'резной натяжной потолок', 'пвх потолок натяжной', 'натяжной потолок msd',
    'натяжной потолок на кухню', 'натяжной потолок в зал', 'натяжной потолок в гостиную',
    'натяжной потолок в спальню', 'натяжной потолок в ванную', 'натяжной потолок в детскую',
    'натяжной потолок в коридор', 'натяжной потолок в прихожую', 'натяжной потолок в туалет',
    'натяжной потолок на балкон', 'натяжной потолок в квартиру', 'натяжной потолок в доме',
    'натяжной потолок в новостройке', 'замер натяжного потолка', 'ремонт натяжного потолка',
    'слив воды с натяжного потолка', 'демонтаж натяжного потолка', 'замена натяжного потолка',
    'светильники для натяжных потолков', 'люстра натяжной потолок',
    'трековые светильники натяжной потолок', 'магнитный трек натяжной потолок',
    'подсветка натяжного потолка', 'освещение натяжной потолок', 'карниз натяжной потолок',
    'ниша для штор натяжной потолок', 'натяжные потолки офис', 'натяжные потолки для бизнеса',
    'натяжные потолки магазин', 'натяжные потолки кафе', 'натяжные потолки юридическим лицам',
    'натяжные потолки люблино', 'натяжные потолки марьино', 'натяжные потолки печатники',
    'натяжные потолки текстильщики', 'натяжные потолки кузьминки', 'натяжные потолки капотня',
    'натяжные потолки братеево', 'натяжные потолки люберцы', 'натяжные потолки котельники',
    'натяжные потолки дзержинский', 'натяжные потолки метро', 'натяжные потолки компания',
]

# Конкуренты из docs/stage-1/konkurenty.md.
COMPETITORS = [
    'master-bobr.ru', 'potolkoff.ru', 'potolki.group', 'potolki-nova.ru',
    'potolkimoskvy.ru', 'yanispotolok.ru', 'ecos-potolki.ru',
]


def slug(text: str) -> str:
    return re.sub(r'[^0-9a-zа-яё]+', '-', text.lower()).strip('-')


def fetch(url: str, dest: pathlib.Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        return
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    for attempt in range(40):
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                data = resp.read()
            dest.write_bytes(data)
            print(f'ok   {dest.name}: {len(data)} байт', flush=True)
            time.sleep(DELAY)
            return
        except urllib.error.HTTPError as err:
            wait = WAIT_429 if err.code == 429 else DELAY * (attempt + 2)
            print(f'wait {dest.name}: HTTP {err.code}, пауза {wait} с', flush=True)
            time.sleep(wait)
        except Exception as err:  # сеть — пробуем ещё раз с паузой
            print(f'retry {dest.name}: {err}', flush=True)
            time.sleep(DELAY * (attempt + 2))
    print(f'FAIL {dest.name}', flush=True)


def main() -> None:
    out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/dl-core')
    (out / 'keywords').mkdir(parents=True, exist_ok=True)
    (out / 'site').mkdir(parents=True, exist_ok=True)
    for seed in SEEDS:
        url = BUKVARIX.format(kind='keywords', q=urllib.parse.quote_plus(seed), num=5000)
        fetch(url, out / 'keywords' / f'{slug(seed)}.csv')
    for domain in COMPETITORS:
        url = BUKVARIX.format(kind='site', q=urllib.parse.quote_plus(domain), num=5000)
        fetch(url, out / 'site' / f'{domain}.csv')
    for area in HH_COUNTRIES:
        fetch(HH_AREAS.format(id=area), out / f'hh-areas-{area}.json')
    manifest = {
        'collected_at': time.strftime('%Y-%m-%d'),
        'seeds': SEEDS,
        'competitors': COMPETITORS,
        'sources': {'keywords': BUKVARIX.format(kind='keywords', q='<seed>', num=5000),
                    'site': BUKVARIX.format(kind='site', q='<domain>', num=5000),
                    'areas': [HH_AREAS.format(id=a) for a in HH_COUNTRIES]},
    }
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding='utf-8')


if __name__ == '__main__':
    main()
