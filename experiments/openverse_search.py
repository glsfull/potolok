"""Поиск фото с открытой лицензией через Openverse (Wikimedia Commons, Flickr) и контактный лист.

    python3 -I experiments/openverse_search.py OUT_DIR "запрос" [страниц] [large]

Четвёртый аргумент large — только крупные кадры (size=large в Openverse): для фона первого экрана.
Переменная SOURCE (например rawpixel или wikimedia) — искать только в этом источнике.

Берёт только лицензии, разрешающие коммерческое использование и изменение (CC0, PDM, BY, BY-SA).
Пишет OUT_DIR/<slug>.json (метаданные: автор, лицензия, ссылка на источник) и OUT_DIR/<slug>-sheet.jpg —
пронумерованные превью, чтобы выбрать кадры глазами.
"""
import io, json, os, re, sys, time, urllib.parse, urllib.request
from PIL import Image, ImageDraw

out, q = sys.argv[1], sys.argv[2]
pages = int(sys.argv[3]) if len(sys.argv) > 3 else 1
large = len(sys.argv) > 4 and sys.argv[4] == 'large'
slug = (re.sub(r'[^a-z0-9]+', '-', q.lower()).strip('-') or 'q') + ('-large' if large else '') + ('-' + os.environ['SOURCE'] if os.environ.get('SOURCE') else '')
UA = {'User-Agent': 'potolok-photo-picker/1.0'}

def get(url, timeout=30):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read()

res = []
for p in range(1, pages + 1):
    params = {'q': q, 'license_type': 'commercial,modification', 'page_size': 20, 'page': p, 'mature': 'false'}
    if large:
        params['size'] = 'large'
    if os.environ.get('SOURCE'):
        params['source'] = os.environ['SOURCE']
    url = 'https://api.openverse.org/v1/images/?' + urllib.parse.urlencode(params)
    try:
        d = json.loads(get(url))
    except Exception as e:
        print('page', p, e); break
    res += d.get('results', [])
meta = [{k: r.get(k) for k in ('id', 'title', 'creator', 'creator_url', 'license', 'license_version', 'license_url',
                                'foreign_landing_url', 'url', 'thumbnail', 'width', 'height', 'source')} for r in res]
json.dump(meta, open(f'{out}/{slug}.json', 'w'), ensure_ascii=False, indent=1)
def thumb_url(m):
    # Превью Openverse часто отвечает 424 — берём превью у самого источника.
    u = m['url'] or ''
    if 'upload.wikimedia.org' in u:
        name = urllib.parse.unquote(u.rsplit('/', 1)[1])
        return 'https://commons.wikimedia.org/w/index.php?' + urllib.parse.urlencode({'title': 'Special:FilePath/' + name, 'width': 320})
    if 'staticflickr.com' in u:
        return re.sub(r'(_[a-z])?\.jpg$', '_n.jpg', u)
    return m['thumbnail']


T = 240
cols = 6
rows = (len(meta) + cols - 1) // cols
sheet = Image.new('RGB', (cols * T, max(1, rows) * (T + 18)), 'white')
dr = ImageDraw.Draw(sheet)
for i, m in enumerate(meta):
    try:
        if 'wikimedia' in (m['url'] or ''):
            time.sleep(1.5)  # Wikimedia отвечает 429 на частые запросы
        im = Image.open(io.BytesIO(get(thumb_url(m), 30))).convert('RGB')
        im.thumbnail((T, T))
        x, y = (i % cols) * T, (i // cols) * (T + 18)
        sheet.paste(im, (x, y))
        dr.rectangle((x, y + T, x + T, y + T + 18), fill='black')
        dr.text((x + 3, y + T + 3), f"{i} {m['license']} {m['width']}x{m['height']} {m['source'][:6]}", fill='yellow')
    except Exception as e:
        print(i, 'thumb fail', e)
sheet.save(f'{out}/{slug}-sheet.jpg', quality=80)
print(slug, len(meta))
