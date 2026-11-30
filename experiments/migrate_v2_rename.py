"""Одноразовая миграция ТЗ v1 → v2 по ответу заказчика от 30.11.2026 (issue #1).

1. Бренд «Мастер потолочник» → «Натяжные потолки», домен master-potolochnik.ru → natyazhnyye-potolki.ru.
2. Префикс собственных модулей и таблиц mp_ → np_ (np — «Натяжные потолки»), маршруты api/mp/ → api/np/.
3. Каталог /natyazhnye-potolki/ → /vidy/ (виды и фактуры) и /pomeshcheniya/ (помещения):
   домен уже содержит ключ «натяжные потолки», повтор в пути (natyazhnyye-potolki.ru/natyazhnye-potolki/…)
   выглядит как переспам и удлиняет URL.
Брендовые фразы, которые нужно переписать по смыслу (не механически), правятся вручную после запуска.
Запуск: python3 experiments/migrate_v2_rename.py  (идемпотентен)
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
FILES = ['docs/TZ.md', 'README.md', 'package.json', 'experiments/build_appendix_csv.py',
         'experiments/build_n8n_workflow.py', 'examples/calculator/calculator.mjs',
         'examples/n8n-autoblog/workflow.test.mjs', 'scripts/check-docs.mjs']
ROOMS = ['na-kuhnyu', 'v-zal', 'v-spalnyu', 'v-vannuyu', 'v-detskuyu', 'v-koridor', 'v-tualet', 'na-balkon',
         'v-kvartiru', 'v-dom', 'v-novostroyku', 'v-ofis']


def migrate(text: str) -> str:
    text = text.replace('master-potolochnik.ru', 'natyazhnyye-potolki.ru')
    text = re.sub(r'(?<![A-Za-z0-9])(oc_)?mp_', lambda m: (m.group(1) or '') + 'np_', text)
    text = text.replace('api/mp/', 'api/np/')
    for room in ROOMS:
        text = text.replace(f'/natyazhnye-potolki/{room}/', f'/pomeshcheniya/{room}/')
    text = text.replace('/natyazhnye-potolki/{помещение}/', '/pomeshcheniya/{помещение}/')
    text = text.replace('/natyazhnye-potolki/', '/vidy/')
    return text


for rel in FILES:
    path = ROOT / rel
    old = path.read_text(encoding='utf-8')
    new = migrate(old)
    if new != old:
        path.write_text(new, encoding='utf-8')
        print(f'{rel}: обновлён')
