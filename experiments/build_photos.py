"""Фото для сайта и 3D-сцены (задача #9, комментарий заказчика 02.12.2026: «нужны реалистичные фото»).

    python3 -I experiments/build_photos.py SRC_DIR            # скачать исходники в SRC_DIR и собрать WebP
    python3 -I experiments/build_photos.py SRC_DIR --sheet    # то же + контактный лист SRC_DIR/sheet.jpg

Только фото с лицензией, разрешающей коммерческое использование и изменение: CC0, общественное достояние,
CC BY, CC BY-SA (Wikimedia Commons, Rawpixel public domain, Flickr). Для Rawpixel — версия editor_1024
(без водяного знака; image_1300 — с водяным знаком, не брать). Wikimedia просит не чаще раза в 1–2 с.

Выход:
- site/staging/theme/potolki/image/photo/<id>-720.webp, <id>-400.webp (4:3, карточки), <id>-wide.webp (8:3,
  шапка страниц «Информации»), hero-*.webp (первый экран главной);
- examples/ceiling-3d/photos/<id>.webp — кадры фото-режима 3D-сцены (без обрезки, шаги — в поле step3d);
- site/staging/theme/potolki/image/photo/credits.html и photos.json — источники, авторы, лицензии, изменения.
Это иллюстрации из открытых фотобанков, а не объекты бригады. Подписи об этом на страницах сайта нет (просьба
заказчика 03.12.2026), но и тексты сайта не выдают их за работы бригады; авторы и лицензии — credits.html
(ссылка «Источники фото» в подвале нужна по CC BY и CC BY-SA).
"""
import html, io, json, os, subprocess, sys, time, urllib.request
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'site/staging/theme/potolki/image/photo')
OUT3D = os.path.join(ROOT, 'examples/ceiling-3d/photos')
CWEBP = os.environ.get('CWEBP', 'cwebp')
UA = {'User-Agent': 'potolok-photo-build/1.0'}
RP = 'https://images.rawpixel.com/editor_1024/'
CC0 = ('CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/deed.ru')
BYSA4 = ('CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/deed.ru')
BYSA3 = ('CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/deed.ru')
BY2 = ('CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0/deed.ru')
PD = ('Общественное достояние', 'https://commons.wikimedia.org/wiki/File:Streched_ceiling.jpg')
WM = 'https://upload.wikimedia.org/wikipedia/commons/'
WMT = 'https://upload.wikimedia.org/wikipedia/commons/thumb/'

# id: источник, подпись, автор, лицензия, страница, фокус обрезки (fx, fy — доля ширины и высоты), где используется.
PHOTOS = [
    dict(id='living', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHgxMDY3MjM3LWltYWdlLWt3dnk0NHJsLmpwZw.jpg',
         title='Free modern living room image', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/5924880/photo-image-public-domain-living-room', focus=(0.5, 0.42),
         use='Главная: первый экран и блок 3D-примерочной; «Виды потолков», «О компании»; 3D-сцена: шаги «Комната» и «Ниша»', hero=True, step3d=True),
    dict(id='matte', url=RP + 'cHJpdmF0ZS9sci9pbWFnZXMvd2Vic2l0ZS8yMDIyLTA1L3B4MTE2OTIyNy1pbWFnZS1rd3Z5NHAxYy5qcGc.jpg',
         title='Free kitchen interior design image', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/5924974/photo-image-light-public-domain-shadow', focus=(0.5, 0.35),
         use='Главная и страница «Матовые потолки»; 3D-сцена: фактура «мат»', step3d=True),
    dict(id='satin', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvZmwxOTUwODU1NjM2OC1pbWFnZS1reWNqdXpzMS5qcGc.jpg',
         title='Wide shot of bedroom', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/6082599/wide-shot-bedroom', focus=(0.5, 0.4),
         use='Главная и страница «Сатиновые потолки»; 3D-сцена: фактура «сатин»', step3d=True),
    dict(id='glossy', url=WMT + '4/4e/Black_Glossy_Stretch_Ceiling.jpg/1920px-Black_Glossy_Stretch_Ceiling.jpg', wm=True,
         title='Black Glossy Stretch Ceiling', author='Spaceceiling', lic=BYSA4,
         page='https://commons.wikimedia.org/wiki/File:Black_Glossy_Stretch_Ceiling.jpg', focus=(0.5, 0.3),
         use='Главная и страница «Глянцевые потолки»; 3D-сцена: фактура «глянец»', step3d=True),
    dict(id='fabric', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHg2NzAwODItaW1hZ2Uta3d2eGs2N3YuanBn.jpg',
         title='Free bedroom photo', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/5922024/photo-image-public-domain-minimal-house', focus=(0.5, 0.4),
         use='Главная и страница «Тканевые потолки»'),
    dict(id='float', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHgxMTAyNTA3LWltYWdlLWt3eXI4Z2hmLmpwZw.jpg',
         title='Free public domain CC0 photo (kitchen and dining room)', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/5962314/free-public-domain-cc0-photo', focus=(0.42, 0.3),
         use='Главная и страница «Парящие потолки»; 3D-сцена: шаг «Парящий профиль»', step3d=True),
    dict(id='shadow', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvZmw0MTI1ODM0NDE1Mi1pbWFnZS1reWJlaWo2Yi5qcGc.jpg',
         title='Modern bathroom, house interior', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/6042971/photo-image-public-domain-house-room', focus=(0.5, 0.4),
         use='Главная и страница «Теневые потолки»'),
    dict(id='level', url=WM + '2/29/Streched_ceiling.jpg', wm=True,
         title='Streched ceiling', author='Pridatko Oleksandr', lic=PD,
         page='https://commons.wikimedia.org/wiki/File:Streched_ceiling.jpg', focus=(0.5, 0.3),
         use='Главная и страница «Двухуровневые потолки»'),
    dict(id='lines', url=WM + '9/96/%D0%A1%D0%B2%D0%B5%D1%82%D0%BE%D0%B2%D1%8B%D0%B5_%D0%BB%D0%B8%D0%BD%D0%B8%D0%B8_%D0%BD%D0%B0_%D0%BD%D0%B0%D1%82%D1%8F%D0%B6%D0%BD%D0%BE%D0%BC_%D0%BF%D0%BE%D1%82%D0%BE%D0%BB%D0%BA%D0%B5.jpg', wm=True,
         title='Световые линии на натяжном потолке', author='Beydik1982', lic=BYSA4,
         page='https://commons.wikimedia.org/wiki/File:%D0%A1%D0%B2%D0%B5%D1%82%D0%BE%D0%B2%D1%8B%D0%B5_%D0%BB%D0%B8%D0%BD%D0%B8%D0%B8_%D0%BD%D0%B0_%D0%BD%D0%B0%D1%82%D1%8F%D0%B6%D0%BD%D0%BE%D0%BC_%D0%BF%D0%BE%D1%82%D0%BE%D0%BB%D0%BA%D0%B5.jpg',
         focus=(0.5, 0.35), use='Главная и страница «Световые линии»'),
    dict(id='seamless', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvc2s2MTQ3LWltYWdlLWt3dng3eW9oLmpwZw.jpg',
         title='Free kitchen image', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/5919667/free-kitchen-image-public-domain-room-cc0-photo', focus=(0.5, 0.35),
         use='Главная и страница «Бесщелевые потолки»'),
    dict(id='kitchen', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvcHgxMjczNjAzLWltYWdlLWt3dnkwOHJnLmpwZw.jpg',
         title='Free modern kitchen interior image', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/5924425/photo-image-public-domain-kitchen-living-room', focus=(0.5, 0.4),
         use='Главная и страница «Потолки на кухню»; «Цены»'),
    dict(id='hall', url=WM + '7/7e/Multilevel_ceiling.jpg', wm=True,
         title='Multilevel ceiling', author='Випсилинг', lic=BYSA3,
         page='https://commons.wikimedia.org/wiki/File:Multilevel_ceiling.jpg', focus=(0.5, 0.4),
         use='Главная и страница «Потолки в зал и гостиную»'),
    dict(id='bedroom', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvcHg5NDUzOTMtaW1hZ2Uta3d2dXI4YjYuanBn.jpg',
         title='Free bedroom interior design', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/5903851/photo-image-public-domain-interior-free', focus=(0.5, 0.4),
         use='Главная и страница «Потолки в спальню»'),
    dict(id='bath', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvc2s2MDI1LWltYWdlLWt3dng3Y2g5LmpwZw.jpg',
         title='Free bathroom image', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/5919754/photo-image-public-domain-minimal-house', focus=(0.5, 0.4),
         use='Главная и страница «Потолки в ванную»'),
    dict(id='kids', url='https://live.staticflickr.com/4030/4679600173_82889512b3_b.jpg',
         title="Kid's room", author='Clarkston SCAMP', lic=BY2,
         page='https://www.flickr.com/photos/49872677@N04/4679600173', focus=(0.5, 0.4),
         use='Главная и страница «Потолки в детскую»'),
    dict(id='corridor', url=RP + 'czNmcy1wcml2YXRlL3Jhd3BpeGVsX2ltYWdlcy93ZWJzaXRlX2NvbnRlbnQvbHIvZnJyZWFsX2VzdGF0ZV9sdXh1cnlfaG9tZS1pbWFnZS1reWJjdW9iMi5qcGc.jpg',
         title='Empty hallway', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/6032915/empty-hallway-free-public-domain-cc0-photo', focus=(0.5, 0.35),
         use='Главная и страница «Потолки в коридор и прихожую»'),
    dict(id='lighting', url=WMT + '6/6d/False_ceiling.jpg/1920px-False_ceiling.jpg', wm=True,
         title='False ceiling', author='Suhail sartaj ahmed shaikh', lic=CC0,
         page='https://commons.wikimedia.org/wiki/File:False_ceiling.jpg', focus=(0.5, 0.4),
         use='Главная: «Свет и дополнительные работы»; страница «Освещение»'),
    dict(id='install', url=WMT + '7/75/Stretch_Ceiling_Installation.jpg/1920px-Stretch_Ceiling_Installation.jpg', wm=True,
         title='Stretch Ceiling Installation', author='Laqfoil Ltd.', lic=BYSA4,
         page='https://commons.wikimedia.org/wiki/File:Stretch_Ceiling_Installation.jpg', focus=(0.45, 0.4),
         use='Главная: «Бесплатный замер»; «Замер и монтаж», «Гарантия и договор»; 3D-сцена: шаги «Полотно» и «Багет»',
         step3d=True),
    dict(id='detector', url=WMT + '8/86/Smoke_detector_on_the_stretch_ceiling_%2801%29.jpg/1920px-Smoke_detector_on_the_stretch_ceiling_%2801%29.jpg', wm=True,
         title='Smoke detector on the stretch ceiling (01)', author='Georg Pik', lic=CC0,
         page='https://commons.wikimedia.org/wiki/File:Smoke_detector_on_the_stretch_ceiling_(01).jpg', focus=(0.5, 0.5),
         use='Страница «Дополнительные работы»'),
    dict(id='spare', url=RP + 'cHJpdmF0ZS9zdGF0aWMvaW1hZ2Uvd2Vic2l0ZS8yMDIyLTA0L2xyL3B4MTI3NDc2NS1pbWFnZS1rd3Z3NXJ4dy5qcGc.jpg',
         title='Free modern kitchen interior image', author='Rawpixel (public domain)', lic=CC0,
         page='https://www.rawpixel.com/image/5912749/image-public-domain-kitchen-interior', focus=(0.5, 0.4),
         use='Страница «Потолки по помещениям»'),
]


def fetch(p, src):
    path = os.path.join(src, p['id'] + ('.webp' if p['url'].startswith(RP) else '.jpg'))
    if not os.path.exists(path):
        if p.get('wm'):
            time.sleep(2)  # Wikimedia отвечает 429 на частые запросы
        data = urllib.request.urlopen(urllib.request.Request(p['url'], headers=UA), timeout=60).read()
        open(path, 'wb').write(data)
    im = Image.open(path)
    im.load()
    return im.convert('RGB')


def crop(im, ratio, focus):
    """Обрезка до соотношения ratio (ширина / высота) вокруг точки focus."""
    w, h = im.size
    if w / h > ratio:
        cw, ch = round(h * ratio), h
    else:
        cw, ch = w, round(w / ratio)
    x = min(max(round(focus[0] * w - cw / 2), 0), w - cw)
    y = min(max(round(focus[1] * h - ch / 2), 0), h - ch)
    return im.crop((x, y, x + cw, y + ch))


def webp(im, path, width, q=72):
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    tmp = path + '.png'
    im.save(tmp)
    subprocess.run([CWEBP, '-quiet', '-q', str(q), '-m', '6', '-metadata', 'none', tmp, '-o', path], check=True)
    os.remove(tmp)
    return im.size


def main():
    src = sys.argv[1]
    os.makedirs(src, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(OUT3D, exist_ok=True)
    manifest = []
    thumbs = []
    for p in PHOTOS:
        im = fetch(p, src)
        files = {}
        c = crop(im, 4 / 3, p['focus'])
        files['720'] = webp(c, f"{OUT}/{p['id']}-720.webp", 720)
        files['400'] = webp(c, f"{OUT}/{p['id']}-400.webp", 400)
        files['wide'] = webp(crop(im, 8 / 3, p['focus']), f"{OUT}/{p['id']}-wide.webp", 1200)
        if p.get('hero'):
            files['hero'] = webp(c, f"{OUT}/hero-900.webp", 900, 78)
            files['hero-600'] = webp(c, f"{OUT}/hero-600.webp", 600, 76)
        if p.get('step3d'):
            files['3d'] = webp(im, f"{OUT3D}/{p['id']}.webp", 1280, 74)
        thumbs.append((p['id'], c))
        manifest.append({'id': p['id'], 'title': p['title'], 'author': p['author'], 'license': p['lic'][0],
                         'license_url': p['lic'][1], 'source': p['page'], 'original': list(im.size), 'use': p['use'],
                         'files': {k: list(v) for k, v in files.items()}})
        print(p['id'], im.size, files)
    json.dump(manifest, open(f'{OUT}/photos.json', 'w'), ensure_ascii=False, indent=1)
    open(f'{OUT}/credits.html', 'w').write(credits(manifest))
    if '--sheet' in sys.argv:
        T = 300
        sheet = Image.new('RGB', (5 * T, ((len(thumbs) + 4) // 5) * (T * 3 // 4 + 20)), 'white')
        from PIL import ImageDraw
        d = ImageDraw.Draw(sheet)
        for i, (name, c) in enumerate(thumbs):
            t = c.resize((T, T * 3 // 4))
            x, y = (i % 5) * T, (i // 5) * (T * 3 // 4 + 20)
            sheet.paste(t, (x, y))
            d.text((x + 4, y + T * 3 // 4 + 4), name, fill='black')
        sheet.save(os.path.join(src, 'sheet.jpg'), quality=82)


def credits(manifest):
    e = html.escape
    rows = '\n'.join(
        f"<tr><td><img src=\"{e(m['id'])}-400.webp\" width=\"160\" height=\"120\" alt=\"\" loading=\"lazy\"></td>"
        f"<td><a href=\"{e(m['source'])}\" rel=\"nofollow noopener\">{e(m['title'])}</a></td><td>{e(m['author'])}</td>"
        f"<td><a href=\"{e(m['license_url'])}\" rel=\"nofollow noopener\">{e(m['license'])}</a></td><td>{e(m['use'])}</td></tr>"
        for m in manifest)
    return f"""<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, follow">
<title>Источники фотографий — natyazhnyye-potolki.ru</title>
<style>
body {{ margin: 0; padding: 32px 4vw 48px; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #14202e; background: #f6f4ef; }}
h1 {{ font-size: 28px; margin: 0 0 8px; }}
p {{ max-width: 60em; }}
table {{ border-collapse: collapse; width: 100%; background: #fff; border-radius: 12px; overflow: hidden; box-shadow: 0 8px 28px rgba(20, 32, 46, .08); }}
th, td {{ padding: 10px 12px; text-align: left; vertical-align: top; border-bottom: 1px solid #e6e1d6; font-size: 14px; }}
th {{ background: #14202e; color: #fff; font-weight: 600; }}
td img {{ display: block; width: 160px; height: 120px; object-fit: cover; border-radius: 8px; }}
a {{ color: #0f6e6a; }}
@media (max-width: 760px) {{ td:first-child, th:first-child {{ display: none; }} }}
</style>
</head>
<body>
<p><a href="/">← На главную</a></p>
<h1>Источники фотографий</h1>
<p>Авторы и лицензии фотографий, использованных на сайте. Все снимки — под свободными лицензиями, разрешающими коммерческое использование и изменение.</p>
<p>Изменения: кадрирование, уменьшение размера, сжатие в WebP. Снимки под CC BY-SA распространяются на тех же условиях (CC BY-SA), что и оригинал.</p>
<table>
<thead><tr><th>Фото</th><th>Название и источник</th><th>Автор</th><th>Лицензия</th><th>Где на сайте</th></tr></thead>
<tbody>
{rows}
</tbody>
</table>
</body>
</html>
"""


if __name__ == '__main__':
    main()
