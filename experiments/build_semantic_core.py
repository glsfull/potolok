"""Сборка семантического ядра этапа 1 из сырых фраз (ТЗ 2.4.1, шаги 3–6; флажок F1).

Вход:
  - каталог с ответами experiments/collect_semantic_core.py (сырые CSV Bukvarix и справочник
    городов hh.ru) — тогда сначала собирается сжатый снимок experiments/data/semantic-core-raw.csv.gz;
  - или сам снимок (по умолчанию), чтобы пересобрать ядро без сети.

Выход:
  - docs/appendix/semantic-core-full.csv  — ядро после чистки: коммерческие запросы по URL карты 2.3.3
    в формате 2.12.1 (+ частотности Bukvarix, оценка по региону 1, источник);
  - docs/appendix/semantic-core-blog.csv  — информационные запросы по рубрикам блога и темам
    blog-topics.csv (в коммерческое ядро не входят, чтобы не было каннибализации);
  - docs/appendix/semantic-core-geo-reserve.csv — Подмосковье и районы Москвы без своих страниц
    (кандидаты в новые гео-страницы, в ядро не входят);
  - docs/stage-1/yadro-otchet.json — цифры для отчёта (сколько фраз, что и почему вычищено).

Запуск:
  python3 -I experiments/build_semantic_core.py                  # из снимка
  python3 -I experiments/build_semantic_core.py /tmp/dl-core     # из свежих сырых данных

Wordstat по региону 1 (задача #9, ключ Yandex Cloud заказчика; experiments/wordstat_api.py):
  - experiments/data/wordstat-top-region1.csv.gz — фразы «Что искали со словом» по маскам
    (seed, phrase, count_ws): дополнительный источник фраз наравне с Bukvarix;
  - experiments/data/wordstat-region1.csv.gz — замер точной частотности «"!фраза"» по региону 1
    (phrase, freq_exact_ws). Если для фразы есть замер, фильтр «< 5» и класс ВЧ/СЧ/НЧ считаются
    по нему, а не по оценке; замер попадает в столбец freq_exact_ws.
  Ключ --export-unmeasured ФАЙЛ выписывает коммерческие фразы без замера, у которых верхняя
  граница частотности (точная по России или базовая Wordstat по региону 1) ≥ 5, — их снимают
  wordstat_api.py и добавляют в снимок (--add-measured ФАЙЛ.csv), затем ядро пересобирается.

Ограничение (честно): кластеризация — по маркерам карты страниц, а не по топ-10 выдачи
(кластеры по топ-10 — через Топвизор/XMLRiver, платно). Информационные фразы блога и гео-резерв
не замерялись: для них частотность по региону 1 — оценка.
"""
import collections
import csv
import gzip
import io
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SNAPSHOT = ROOT / 'experiments' / 'data' / 'semantic-core-raw.csv.gz'
CITIES = ROOT / 'experiments' / 'data' / 'cities.txt.gz'
DRAFT = ROOT / 'docs' / 'appendix' / 'semantic-core.csv'
BLOG = ROOT / 'docs' / 'appendix' / 'blog-topics.csv'
METRO = ROOT / 'docs' / 'appendix' / 'metro-stations.csv'
OUT = ROOT / 'docs' / 'appendix' / 'semantic-core-full.csv'
GEO_OUT = ROOT / 'docs' / 'appendix' / 'semantic-core-geo-reserve.csv'
BLOG_OUT = ROOT / 'docs' / 'appendix' / 'semantic-core-blog.csv'
REPORT = ROOT / 'docs' / 'stage-1' / 'yadro-otchet.json'
WS_TOP = ROOT / 'experiments' / 'data' / 'wordstat-top-region1.csv.gz'
WS_EXACT = ROOT / 'experiments' / 'data' / 'wordstat-region1.csv.gz'

MIN_EXACT = 5            # 2.4.1, шаг 3: нулевые по точной частотности (< 5) удаляются
HF, MF = 1000, 100       # 2.4.1, шаг 4: ВЧ ≥ 1000, СЧ 100–999, НЧ < 100
# Доля региона 1 (Москва и область) в спросе по России — допущение, пока нет выгрузки Wordstat
# по региону 1 (Q25). Чувствительность к доле считается в отчёте (SHARES).
REGION_SHARE = 0.25
SHARES = (0.15, 0.2, 0.25, 0.3, 0.4)
MOSCOW = r'москв|мск|\bмо\b|московск|подмоск|столиц'
CORE_HEADER = ['cluster', 'query', 'query_type', 'freq_class_estimate', 'freq_exact_ws', 'intent', 'url', 'title', 'h1',
               'description', 'is_main']
HEADER = CORE_HEADER + ['freq_exact_ru', 'freq_base_ru', 'freq_region1_est', 'source']
BLOG_HEADER = ['query', 'category', 'blog_topic', 'blog_title', 'freq_exact_ru', 'freq_base_ru', 'freq_region1_est']

# Главная ('/') собирает общие коммерческие фразы. Если во фразе есть хоть одно слово вне этого
# списка (бренд, материал, мелкий город, имя), фраза не попадает в ядро, а уходит в список ручной
# проверки отчёта — так в главный кластер не протекает мусор, не пойманный фильтрами.
HOME_ROOTS = re.compile(r'(натяжн|потол|купить|заказ|магазин|премиум|элитн|качеств|москв|мск|столиц|цен[аыуе]?$|'
                        r'стоимост|сколько|стоит|недорог|дешев|бюджетн|эконом|компани|фирм|организац|мастер|установ|'
                        r'устанавл|монтаж|сделать|поставить|натянуть|хорош|лучш|надежн|услуг|сайт|официальн|быстро|'
                        r'срочно|сегодня|выезд|бесплатн|рядом|близко|недалеко|метр|квадратн|ключ|любой|любые|сложност|'
                        r'современн|изготовл|размер|област|красив|модн|новинк|новые|виды|вид$|каталог|фото|пример|'
                        r'работ[аы]?$|отделк|ремонт|производител)[а-я]*')
HOME_SHORT = {'в', 'во', 'на', 'для', 'с', 'со', 'и', 'по', 'от', 'под', 'за', 'кв', 'м2', 'м²', '1', 'один', 'день',
              'года', 'год', '2025', '2026'}


def home_ok(q: str) -> bool:
    return all(w in HOME_SHORT or HOME_ROOTS.fullmatch(w) for w in q.split())


# ---------- Чистка (2.4.1, шаг 3) ----------
# Нецелевые запросы: «своими руками», вакансии, обучение, опт, производство, материалы и т. п.
NON_TARGET = [
    ('своими руками', r'своими|сам(ому|остоятельно)|самим|в домашних условиях|diy'),
    ('вакансии и обучение', r'ваканси|работа |работу|требуются|требуется|монтажник|обучени|курсы|научиться|школа монтаж|резюме|зарплат|заработ|сотрудник'),
    ('опт и производство', r'\bопт|оптом|производств|производител|\bзавод|фабрик|поставщик|дилер|франшиз|бизнес[- ]план|открыть бизнес|как бизнес'),
    ('оборудование и материалы', r'\bкант\b|вентилятор|вытяжк|оборудовани|инструмент|пушк|станок|тепловентилятор|газов|баллон|шпател|гарпун|багет|профил|плинтус|молдинг|вставк|заглушк|комплектующ|клей|кронштейн|закладн|термокольц|термоколец|заплатк|крепеж|\bлюк|бордюр|втулк|соединител|разделител|направляющ|ремкомплект|\bпк ?\d|\bbh ?\d|\bам ?1\b|все для натяжн|аксессуар|комплект|материал(ы|ов)? для|\bузел|диффузор|полотно (пвх )?купить|рулон|ширина полотна|клинь'),
    ('бу, маркетплейсы и сайты', r'приложени|программ|визитк|реклам|логотип|менеджер|раскройщик|выставк|фарпост|пинтерест|pinterest|валберис|\bб ?у\b|бывш|авито|avito|юла|озон|ozon|вайлдбер|wildberries|леруа|мерлен|оби\b|петрович|касторам|максидом|икеа|ikea|яндекс маркет|алиэкспресс|aliexpress'),
    ('не про услугу', r'черный список|скачать|реферат|презентаци|игра|майнкрафт|minecraft|сонник|снится|приснил|анекдот|прикол|мем\b|стих|песн|чертеж|dwg|autocad|автокад|3ds|архикад|sketchup|скетчап|revit|мебел|армстронг|кассетн|реечн|подвесн|потолочн(ая|ые) плитк|плитка|пенопласт|обои|покраск|покрас|натяжные стены|натяжная стена|побелк|штукатур|шпаклев|окраск|автомобил|машин|салон авто|потолок авто|потолка авто|лодк|\bкатер|грузов|газел|ваз|лада'),
    ('другие страны', r'\bминск|\bбеларус|\bбелорус|\bгомел|\bбрест|\bвитебск|\bмогилев|\bгродн|\bмозыр|\bбобруйск|\bбарановичи|\bпинск|\bборисов\b|борисове\b|\bорш[аеи]\b|\bсолигорск|\bмолодечн|\bлид[аеу]\b|\bжлобин|\bсветлогорск|\bречиц|\bновополоцк|\bполоцк|\bказахстан|\bалмат|\bастан|\bкараганд|\bшымкент|\bактоб|\bпавлодар|\bусть-каменогорск|\bсемей\b|\bкишинев|\bкиев\b|киеве\b|киевск[а-я]* област|\bхарьков|\bодесс|\bднепр|\bзапорож|\bльвов|\bкривой рог|\bниколаев|\bвинниц|\bхерсон|\bполтав|\bчернигов|\bчеркас|\bжитомир|\bсум[аыи]\b|\bровно\b|\bташкент|\bбишкек|\bереван|\bбаку|\bтбилиси|\bрига|\bталлин|\bвильнюс|\bузбекистан|\bкиргиз|\bармени|\bгрузи|\bазербайдж|\bлатви|\bлитв|\bэстони|\bизраил|\bгермани|\bсша|\bамерик'),
    ('адреса конкурентов', r'\bул\b|улиц|проспект|\bпр-т|переул|\bд \d|адрес'),
    # Оборванные подсказки («натяжные потолки с», «в натяжной потолок») и «для натяжного потолка» —
    # без услуги в запросе это поиск комплектующих, а не заказ потолка.
    ('обрывки и комплектующие', r'^(в|на|с|для|по|и) (натяжн|потол)[а-я]*( (натяжн|потол)[а-я]*)?$|\s(в|во|на|с|со|для|по|и|от|под)$|^(магазин[а-я]* )?для натяжн[а-я]* потолк[а-я]*$'),
]
# Чужие бренды (компании-конкуренты и сети). Производители полотен, с которыми работает заказчик
# (MSD, Descor, Clipso, Cold Stretch), брендами-конкурентами не считаются.
BRANDS = re.compile(r'(?<![а-яa-z])(' + '|'.join([
    'випсилинг', 'vipceiling', 'vip ceiling', 'мастер бобр', 'бобр', 'бобер', 'master bobr', 'потолочкин',
    'румэксперт', 'рум эксперт', 'roomexpert', 'румопт', 'оптсилинг', 'престиж', 'бауф', 'bauf', 'потолкофф',
    'potolkoff', 'потолкоф', 'потолковый', 'центр натяжных потолков', 'центр натяжного потолка', 'g point', 'артсофит', 'арт софит', 'экос', 'ecos', 'янис', 'yanis', 'потолки нова', 'potolki nova', 'потолки групп', 'potolki group',
    'потолки москвы', 'некст', 'сапфир', 'мегастрой', 'эрмитаж', 'ламбре', 'lumfer', 'pongs', 'понгс', 'teqtum',
    'текстум', 'kraft', 'крафт', 'evolution', 'эволюшн', 'ceiling art', 'альтер', 'потолкин', 'потолки ру',
    'мега потолок', 'максимум потолков', 'мир потолков', 'альфа', 'омега', 'элит потолок', 'лидер потолок',
    'экопотолок', 'эко потолок', 'вектор', 'оптима', 'потолок сити', 'сити потолок', 'nova', 'нова',
    'everest', 'эверест', 'геометрия', 'сигма', 'sigma', 'декен', 'deken', 'мультикрафт', 'инталия', 'ecofol', 'ecofole', 'флекси', 'авантаж', 'зевс',
    'потолочник', 'генвик', 'ярмак', 'никомакс', 'еврокраб', 'мануфактура', 'адастра', 'лемана', 'шуттерсток',
    'ecola', 'denkirs', 'денкерс', 'денкирс', 'тектум', 'черутти', 'cerutti', 'софлекс', 'алези', 'ферико',
    'люмфер', 'halead', 'верхаус', 'евроформат', 'саламандра', 'гедеон', 'альтеза', 'кассиопея', 'невада', 'невадо',
    'nevado', 'visp', 'adesign', 'prestige', 'м1', '7 небо', 'седьмое небо', 'маркмакс', 'сокора', 'азиза', 'гудвин', 'geometry', 'mario', 'марио', 'ascona', 'аскона', 'premium потолки',
]) + r')(?![а-яa-z])')

# Слова-исключения: совпадают с названиями городов, но здесь это цвет, свойство и т. п.
# Исключения из NON_TARGET: фраза про услугу, хотя в ней есть слово-маркер категории.
SERVICE_OK = {
    'оборудование и материалы': r'^(натяжн[а-я]* потол[а-я]*|потол[а-я]* натяжн[а-я]*) (с )?(теневы[а-я]*|паряще?[а-я]*) профил'
                                r'|(монтаж|установк)[а-я]* (теневого |парящего )?профил[а-я]* (для )?натяжн',
    'опт и производство': r'^(?!.*(опт|дилер|завод|фабрик)).*от производител',
}

CITY_FALSE_FRIENDS = {
    'белый', 'чернь', 'космос', 'светлый', 'звездный', 'радужный', 'ясный', 'мирный', 'советский', 'заречный', 'черный',
    'красный', 'зеленый', 'новый', 'полярный', 'солнечный', 'отрадный', 'снежный', 'луч',
    'гардин', 'кухня', 'зал', 'бор', 'остров', 'камень', 'горный', 'лесной', 'дачный', 'восточный',
    'северный', 'южный', 'западный', 'центральный', 'приморский', 'майский', 'летний', 'весенний',
    'ленинский', 'первомайский', 'октябрьский', 'комсомольский', 'пролетарский', 'кировский',
    'высокий', 'нижний', 'верхний', 'великий', 'малый', 'большой', 'старый',
    'балтийск', 'светлогорск', 'артем', 'мама', 'ванино', 'ванна', 'бабушкин', 'зима',
    'шахты', 'поляны', 'двери', 'печоры', 'урюпинск', 'карабаш', 'лермонтов',
    'павловский', 'римская',
    'звезда', 'ключ', 'ключи', 'хрущевка', 'образцы', 'сатино', 'сатинка', 'глянец', 'матовый', 'тень',
    'свет', 'светлая', 'подсветка', 'лампа', 'люстра', 'рамка', 'профиль', 'потолок', 'потолки', 'небо',
    'полотно', 'цена', 'цены', 'фото', 'ванная', 'спальня', 'детская', 'коридор', 'балкон', 'офис',
    'тканевый', 'белая', 'черная', 'красная', 'зеленая', 'синяя', 'голубая', 'серая', 'золотая', 'линия',
    'линии', 'трек', 'карниз', 'ниша', 'штора', 'дом', 'дача', 'квартира', 'комната', 'монтаж', 'замер',
    'голубое', 'новинки', 'черное', 'белое', 'красное', 'зеленое', 'синее', 'светлое', 'звездное', 'новое', 'золотое', 'ясное',
    'лесное', 'южное', 'северное', 'верхнее', 'нижнее', 'большое', 'малое', 'дальнее', 'среднее', 'высокое',
    'теплое', 'светлый', 'зеркальный', 'матовое', 'глянцевое', 'сатиновое', 'тканевое', 'парящее', 'прямое',
    'ремонт', 'мастер', 'гарантия', 'акция', 'скидка', 'отзыв', 'отзывы', 'вода', 'парящий', 'теневой',
}


def norm(text: str) -> str:
    text = text.lower().replace('ё', 'е')
    text = re.sub(r'[^0-9a-zа-я+\- ]+', ' ', text)
    return re.sub(r'\s+', ' ', text).strip()


def stem(word: str) -> str:
    """Грубая основа для сопоставления падежей: «казань» ~ «казани», «омск» ~ «омске»."""
    word = norm(word)
    if len(word) > 5 and word[-1] in 'аеиоуыэюяьй':
        word = word[:-1]
    if len(word) > 6 and word[-1] in 'аеиоуыэюяьй':
        word = word[:-1]
    return word


# ---------- Кластеры коммерческого интента: маркеры → URL карты 2.3.3 ----------
# Порядок важен: сначала узкие маркеры (слив воды, трековые светильники), потом общие (цена, установка).
RULES = [
    ('/uslugi/sliv-vody/', r'слив|слить|залил|затоп|протек|протечк|убрать воду|вода на натяжн|воды с натяжн|водой'),
    ('/uslugi/demontazh/', r'демонтаж|демонтир|снять натяжн|снятие|снимают натяжн|снять потол|разобрать'),
    ('/uslugi/zamena-polotna/', r'замен|поменять|перетяж|перетянуть|перетягив'),
    ('/uslugi/remont/', r'ремонт|порвал|порез|прокол|дыр|заклеить|заделать|провис|лопнул|разрыв|почин|отошел|отклеил|восстанов|устранить|подтянуть|морщин|складк|запах'),
    ('/uslugi/zamer/', r'замер'),
    ('/uslugi/skrytyy-karniz/', r'карниз|ниш[аиуе]? (для|под) штор|штор|гардин|тюл'),
    ('/osveshchenie/trekovye-svetilniki/', r'трек|магнитн|шинопровод'),
    ('/osveshchenie/konturnaya-podsvetka/', r'контурн|светодиодн(ая|ой) лент|лент[аыой] светодиод|led лент|неон'),
    ('/vidy/so-svetovymi-liniyami/', r'светов(ые|ыми|ая|ой|ых) лини|лини(ями|и|я) светов|с линиями\b|светов(ое|ым) окн|лини[яи] свет|световые|светящ(иеся|ейся) лини|линейн(ые|ый) светильник'),
    ('/vidy/zvezdnoe-nebo/', r'звезд|галакти|космос|небо'),
    ('/vidy/paryashchie/', r'паря|плавающ|летящ|порхающ'),
    ('/vidy/tenevye/', r'тенев|с тенью|теневым'),
    ('/vidy/besshchelevye/', r'бесщел|безщел|без щел|без зазор|без вставк'),
    ('/uslugi/ustanovka-svetilnikov/', r'(установ|монтаж|врез|подключ|повес|крепл|закреп|перенос|отверст).*(светильник|люстр|точечн|спот|лампоч|ламп)|(светильник|люстр|точечн|спот|лампоч|ламп).*(установ|монтаж|врез|подключ|повес|крепл|закреп|перенос|отверст)'),
    ('/osveshchenie/svetilniki/', r'светильник|точечн|спот|люстр|лампоч|ламп[аыу]\b|лампы|бра\b|плафон|gx53|gx 53|гх53|mr16'),
    ('/vidy/s-podsvetkoy/', r'подсвет|светящ|с освещ|с диодами|с подсвет|светодиод|с led'),
    ('/osveshchenie/', r'освещ|свет\b|света\b|светом\b'),
    ('/vidy/s-fotopechatyu/', r'фотопечат|фото печат|печать|печатью|рисун|принт|3д|3d|изображен|фотообо|картин|роспис|облак|3 д\b|под дерев|под мрамор|под бетон|небесн'),
    ('/vidy/reznye/', r'резн|перфорир|вырез'),
    ('/vidy/dvuhurovnevye/', r'двухуровн|двух уровн|двойн|2 уровн|2х уровн|2-х уровн|многоуровн|трехуровн|трех уровн|уровнев|ступенч|двухъярус|комбинирован|фигурн|криволин|ломан'),
    ('/vidy/pvh-ili-tkanevye/', r'(пвх|пленоч|виниловы).*(ткан)|(ткан).*(пвх|пленоч|виниловы)'),
    ('/vidy/tkanevye/', r'ткан|текстил|descor|дескор|clipso|клипсо|клипсу|бесшовн|дышащ'),
    ('/vidy/satinovye/', r'сатин'),
    ('/vidy/glyancevye/', r'глянц|глянец|зеркальн|лаков'),
    ('/vidy/matovye/', r'матов'),
    ('/vidy/chernye/', r'черн|черно'),
    ('/vidy/belye/', r'\bбел(ый|ые|ого|ая|ых|ом)\b'),
    ('/vidy/cvetnye/', r'цветн|красн|син(ий|ие|его)|голуб|зелен|бежев|\bсер(ый|ые|ого)\b|коричн|желт|фиолет|розов|бирюз|цвет|оттен|графит|молочн|кремов|золот|серебр|бордов|оранжев|салатов'),
    ('/vidy/nedorogie/', r'недорог|дешев|эконом|бюджет|доступн|низк(ой|ие) цен|бесплатн|за 1 руб|рубль'),
    ('/pomeshcheniya/na-kuhnyu/', r'кухн|кухон|столов'),
    ('/pomeshcheniya/v-zal/', r'\bзал|гостин'),
    ('/pomeshcheniya/v-spalnyu/', r'спальн'),
    ('/pomeshcheniya/v-vannuyu/', r'ванн|душ'),
    ('/pomeshcheniya/v-detskuyu/', r'детск'),
    ('/pomeshcheniya/v-koridor/', r'коридор|прихож|холл|тамбур'),
    ('/pomeshcheniya/v-tualet/', r'туалет|санузел|санузл|с у\b'),
    ('/pomeshcheniya/na-balkon/', r'балкон|лоджи'),
    ('/pomeshcheniya/v-novostroyku/', r'новостро|новый дом|ипотек|без отделки|с черновой'),
    ('/pomeshcheniya/v-dom/', r'частн|в доме|для дома|\bдом[ау]?\b|коттедж|дач|загород|деревян|бревен|брус(?!\s*пвх)|таунхаус|мансард|чердак|скатн|наклонн|баня|бане|бани\b'),
    ('/pomeshcheniya/v-kvartiru/', r'квартир|однушк|двушк|трешк|студи|хрущев|панельн|сталинк|комнатн'),
    ('/pomeshcheniya/', r'комнат|помещени|гардероб|кабинет|мансард|лестниц|котельн|гараж|подвал'),
    ('/dlya-biznesa/ofisy/', r'офис'),
    ('/dlya-biznesa/magaziny/', r'магазин(ов|а|е|ы)? (одежд|продукт)|торгов|бутик|в магазин|для магазин|шоурум'),
    ('/dlya-biznesa/restorany-i-kafe/', r'кафе|ресторан|\bбар\b|столовая|кофейн|гостиниц|отел|хостел'),
    ('/dlya-biznesa/medicina-i-obrazovanie/', r'больниц|клиник|медицин|стоматолог|школ|детский сад|садик|поликлин|аптек|лаборатор|чист(ых|ые) помещ|бассейн|спорт|фитнес'),
    ('/dlya-biznesa/zastroyshchikam/', r'застройщ|девелоп|жк\b|жилой комплекс|объект|подряд|субподряд'),
    ('/dlya-biznesa/tendery/', r'тендер|госзакуп|закупк|44 ?фз|223 ?фз|аукцион'),
    ('/dlya-biznesa/', r'юридическ|юр лиц|организаци|бизнес|коммерческ|безнал|склад|ангар|цех|промышлен|большие площад|больших площад|площадь от'),
    ('/o-kompanii/garantiya/', r'гаранти'),
    ('/o-kompanii/oplata-i-rassrochka/', r'рассрочк|кредит|оплат|в долг|частям'),
    ('/o-kompanii/sertifikaty/', r'сертифик|гост|пожар|негорюч|огнестойк|экологич|безопасн|вредн|вред\b|токсичн|санитар'),
    ('/vidy/', r'без нагрева|без нагревания|без пушки|холодн(ого|ый) монтаж|акустич|образц'),
    ('/otzyvy/', r'отзыв|рекомендац|форум'),
    ('/o-kompanii/', r'компани|фирм|организац|рейтинг|лучш|топ\b|надежн|проверен|официальн|сайт|производитель|бренд|какую выбрать'),
    ('/akcii/', r'акци|скидк|распрод|подар|выгодн|спецпредлож|черная пятница|промокод|купон'),
    ('/kalkulyator/', r'калькул|рассчит|расчет|посчит|онлайн расч|онлайн'),
    ('/ceny/', r'цен|стоимост|стоит|стоят|прайс|расценк|м2|м 2|кв м|квадрат|за метр|метр квадрат|за 1|смет|руб|₽|сколько'),
    ('/uslugi/pod-klyuch/', r'под ключ'),
    ('/uslugi/ustanovka/', r'установ|монтаж|натяну|натяг|поставить|постав|сделать|сделают|натяжк|мастер|бригад|вызвать|выезд|заказ|в день|за день|за 1 день|срочн|быстр'),
    ('/vidy/', r'виды|вид\b|типы|какие бывают|фактур|разновидн|каталог|ассортимент|пвх|пленоч|виниловы|полотн|msd|мсд|cold stretch|колд стретч|материал|прозрачн|полупрозрачн|светопрозрачн|французск|немецк|китайск|бельгийск|европейск|российск'),
    ('/portfolio/', r'фото|галере|пример|работ[ыа]?\b|в интерьере|интерьер|дизайн|идеи|вариант|картинк|смотреть|красив|современ|необычн|стильн|модн|оригинальн'),
    ('/metro/', r'метро|станци'),
    ('/kontakty/', r'адрес|телефон|контакт|как добраться|люблинская|номер'),
    ('/faq/', r'вопрос|faq|ответ'),
    ('/uslugi/', r'услуг'),
    ('/', r''),   # всё остальное коммерческое без уточнений — главная (натяжные потолки москва, купить…)
]
GEO_PAGES = [
    ('/rayony/lyublino/', r'люблин'), ('/rayony/maryino/', r'марьин'), ('/rayony/pechatniki/', r'печатник'),
    ('/rayony/tekstilshchiki/', r'текстильщик'), ('/rayony/kuzminki/', r'кузьминк'), ('/rayony/kapotnya/', r'капотн'),
    ('/rayony/brateevo/', r'братеев'), ('/rayony/lyubercy/', r'люберц'), ('/rayony/kotelniki/', r'котельник'),
    ('/rayony/dzerzhinskiy/', r'дзержинск(ий|ом|ого)\b'),
    ('/rayony/', r'юго-восток|юго восток|юв[ао]о?\b|юго-восточн|юго восточн|район'),
]

# ---------- Информационный интент → блог (2.4.1, шаг 5) ----------
INFO = (r'^(как|какой|какие|какая|какое|каким|что|чем|почему|зачем|когда|где|можно ли|нужно ли|стоит ли|отличи|разница|сравнен|плюсы|минусы)\b'
        r'|\b(как|какой|какие|какая|какое|что лучше|чем отлича|почему|зачем|можно ли|нужно ли|стоит ли|плюсы|минусы|вред|вредно|опасн|видео|инструкц|технолог|этапы|схема|процесс|своими|сохнет|служит|срок службы|высота|опуска|занимает|съедает|сколько (времени|сантиметр|см|служ|держ|воды|длится|сохнет|нужно светильник|светильник|ламп)|почему|отзывы о вреде|правда|миф|уход|мыть|помыть|чист|мыть|протереть|запах|конденсат|плесен|грибок|статическ|пыль|электризу|зимой|холод|мороз|не отапливаем|шумоизоляц|звукоизоляц|шумк|проводк|вентиляц|утепл|альтернатив|гипсокартон|гкл|крепит|крепят|креплени|крепится|из чего|устройство|конструкци|каркас|недостатк|достоинств|преимуществ|разниц|отлича|в чем|расположени)')
BLOG_CATEGORIES = [
    ('uhod-i-remont', r'уход|мыть|помыть|чист|протереть|ремонт|слив|вода|затоп|провис|запах|порез|дыр|прокол|лопнул|плесен|грибок|конденсат|пыль|электризу|зимой|холод|мороз|не отапливаем'),
    ('osveshchenie', r'освещ|свет|люстр|ламп|спот|подсвет'),
    ('ceny-i-smeta', r'цен|стоим|смет|стоит|руб|дешев|дорог|скидк|выгодн'),
    ('montazh', r'монтаж|установ|натяну|натяг|технолог|этап|профил|багет|крепл|высота|опуска|сколько времени|занимает|съедает|процесс|инструкц|схема|видео|сантиметр|см\b|делают'),
    ('dizayn-i-idei', r'дизайн|иде|фото|цвет|интерьер|вариант|звезд|рисун|печат|стиль|красив|двухуровн|паря|тенев|лини'),
    ('vybor-potolka', r''),
]


def load_raw(src: pathlib.Path):
    """Сырые строки: (фраза, базовая частотность, точная частотность, источник)."""
    rows = []
    if src.is_dir():
        for kind in ('keywords', 'site'):
            for f in sorted((src / kind).glob('*.csv')):
                with open(f, encoding='utf-8-sig', newline='') as fh:
                    reader = csv.reader(fh, delimiter=';')
                    head = next(reader, None)
                    if not head:
                        continue
                    for row in reader:
                        if kind == 'keywords' and len(row) >= 5:
                            rows.append((row[0], row[3], row[4], 'bukvarix:' + f.stem))
                        elif kind == 'site' and len(row) >= 6:
                            # ключ; результатов; слов; символов; базовая; точная; позиция
                            rows.append((row[0], row[4], row[5], 'site:' + f.stem))
        build_snapshot(rows)
        build_cities(src)
        return rows
    with gzip.open(src, 'rt', encoding='utf-8', newline='') as fh:
        reader = csv.reader(fh)
        next(reader)
        return [tuple(r) for r in reader]


def build_snapshot(rows) -> None:
    """Сжатый снимок всех сырых строк (для пересборки без сети и сверки цифр отчёта)."""
    SNAPSHOT.parent.mkdir(parents=True, exist_ok=True)
    keep = sorted(rows)
    keep.sort(key=lambda r: (r[0], r[3]))
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator='\n')
    w.writerow(['phrase', 'freq_base', 'freq_exact', 'source'])
    w.writerows(keep)
    with gzip.GzipFile(SNAPSHOT, 'wb', mtime=0) as gz:
        gz.write(buf.getvalue().encode('utf-8'))


COUNTRIES = {113: '', 16: 'Беларусь', 40: 'Казахстан', 5: 'Украина'}


def build_cities(src: pathlib.Path) -> None:
    """Города из hh.ru: «регион|город» по строке (для чистки и гео-резерва).

    Для России регион — субъект РФ (строка «регион|регион» — сам субъект, его название тоже
    ищется во фразах); для соседних стран регион — название страны.
    """
    lines = set()
    for area, country in COUNTRIES.items():
        path = src / f'hh-areas-{area}.json'
        if not path.exists():
            continue
        data = json.loads(path.read_text(encoding='utf-8'))

        def walk(node, region):
            for child in node.get('areas', []):
                name = child['name']
                reg = country or region or name
                lines.add(f'{reg}|{name}')
                walk(child, reg)
        walk(data, None)
    with gzip.GzipFile(CITIES, 'wb', mtime=0) as gz:
        gz.write(('\n'.join(sorted(lines)) + '\n').encode('utf-8'))


class CityIndex:
    """Поиск городов РФ (кроме Москвы) во фразе: индекс по основам слов вместо тысяч regex."""
    ALIASES = [('Санкт-Петербург', 'Санкт-Петербург', r'спб|питер|петербург[а-я]*|санкт'),
               ('Ростовская область', 'Ростов-на-Дону', r'ростов[а-я]{0,3}'),
               ('Нижегородская область', 'Нижний Новгород', r'нижн[а-я]* новгород[а-я]{0,2}|н новгород[а-я]{0,2}'),
               ('Нижегородская область', 'Дзержинск', r'дзержинск[еа]?'),
               ('Башкортостан', 'Уфа', r'уф[аеуы]'),
               ('Свердловская область', 'Екатеринбург', r'екб|екат|ебург[а-я]{0,2}'),
               ('Новосибирская область', 'Новосибирск', r'нск|новосиб'),
               ('Республика Крым', 'Крым', r'крым[а-я]{0,2}|ялт[аеуы]|керч[ьи]'),
               ('Камчатский край', 'Камчатка', r'камчатк[аеиу]'),
               ('Республика Саха (Якутия)', 'Якутия', r'якути[яюи]'),
               ('Новые регионы', 'ДНР/ЛНР', r'днр|лнр|донецк[а-я]{0,3}|луганск[а-я]{0,3}|мариупол[а-я]{0,3}|макеевк[а-я]{0,2}|горловк[а-я]{0,2}|мелитопол[а-я]{0,3}')]

    REGION_WORDS = {'область', 'край', 'республика', 'автономный', 'автономная', 'округ', 'ао', 'югра', 'алания',
                    'северная', 'кузбасс', 'чувашия', 'саха'}
    FOREIGN = {'Беларусь', 'Казахстан', 'Украина'}
    ADJ = r'(ое|ий|ый|ой|ая)$'
    ADJ_ENDINGS = {'ое', 'ого', 'ому', 'ом', 'ий', 'ый', 'ой', 'ая', 'ую', 'ей'}
    ENDINGS = {'', 'а', 'е', 'и', 'у', 'ы', 'о', 'ь', 'я', 'ю', 'й', 'ом', 'ем', 'ой', 'ей', 'ам', 'ям', 'ах', 'ях', 'ью'}

    def __init__(self) -> None:
        self.single = {}                               # основа -> (регион, город)
        self.multi = collections.defaultdict(list)     # основа 1-го слова -> [(регион, город, regex)]
        self.adjective = {}                            # основа прилагательного -> (регион, город)
        self.moscow_oblast = set()
        self.foreign_exact = {}                        # города соседних стран: только точное слово
        self.aliases = [(r, c, re.compile(r'(?<![а-я])(' + rx + r')(?![а-я])')) for r, c, rx in self.ALIASES]
        entries = []
        for line in gzip.decompress(CITIES.read_bytes()).decode('utf-8').splitlines():
            region, city = line.split('|', 1)
            if region in ('Москва', 'Московская область') and city == region:
                continue
            city_n = norm(re.sub(r'\(.*?\)', '', city))
            if not city_n or city_n == 'москва':
                continue
            words = city_n.replace('-', ' ').split()
            if city == region:
                # Сам субъект РФ: «Пензенская область» -> «пензенск(ой)», «Республика Мордовия» -> «мордови(я)».
                words = [w for w in words if w not in self.REGION_WORDS][:1]
                if not words:
                    continue
            if len(words) == 1 and (words[0] in CITY_FALSE_FRIENDS or len(words[0]) < 4):
                continue
            # Города РФ важнее одноимённых в соседних странах («Иваново» — не Брестская область).
            # При совпадении основ берётся более короткое (обычно более крупное) название,
            # при равной длине — Подмосковье: для него важнее гео-резерв, чем удаление.
            entries.append((region in self.FOREIGN, city != region, len(city_n), region != 'Московская область', region, city, words))
        for _, _, _, _, region, city, words in sorted(entries):
            city = re.sub(r'\s*\(.*?\)', '', city).strip()
            if region in self.FOREIGN and len(words) == 1:
                # Мелкие города соседних стран по основе дают ложные совпадения («черной» ~ «Черни»),
                # поэтому для них — только точное слово.
                self.foreign_exact.setdefault(words[0], (region, city))
                continue
            if region == 'Московская область':
                self.moscow_oblast.add(city)
            if len(words) == 1 and re.search(self.ADJ, words[0]):
                # Прилагательные (Раменское, Волжский): основа + окончание прилагательного.
                self.adjective.setdefault(re.sub(self.ADJ, '', words[0]), (region, city))
            elif len(words) == 1:
                self.single.setdefault(self.key(words[0]), (region, city))
            else:
                parts = [re.escape(w) if len(stem(w)) < 4 else re.escape(stem(w)) + r'[а-я]{0,3}' for w in words]
                rx = re.compile(r'(?<![а-я])' + r'[ -]'.join(parts) + r'(?![а-я])')
                self.multi[self.key(words[0])].append((region, city, rx))

    @staticmethod
    def key(word: str) -> str:
        """Основа для индекса: без конечной гласной («пенза» -> «пенз», «химки» -> «химк»)."""
        s = stem(word)
        if s == word and len(word) >= 5 and word[-1] in 'аеиоуыэюяьй':
            s = word[:-1]
        return s if len(s) >= 4 else word

    def find(self, q: str):
        for region, city, rx in self.aliases:
            if rx.search(q):
                return region, city
        for token in q.replace('-', ' ').split():
            for size in (len(token) - 2, len(token) - 3):
                if size >= 4 and token[size:] in self.ADJ_ENDINGS and token[:size] in self.adjective:
                    return self.adjective[token[:size]]
            # Основа + падежное окончание: «казань» ~ «казани», «омск» ~ «омске».
            # Прилагательные («звездное», «сатиновый») с городами не путаются.
            for size in range(len(token), max(len(token) - 4, 3), -1):
                prefix, ending = token[:size], token[size:]
                if ending not in self.ENDINGS:
                    continue
                for region, city, rx in self.multi.get(prefix, ()):
                    if rx.search(q):
                        return region, city
                if prefix in self.single:
                    return self.single[prefix]
            if len(token) >= 6 and stem(token) in self.single:   # «евпатория» -> «евпатор»
                return self.single[stem(token)]
            for size in range(len(token), max(len(token) - 3, 3), -1):  # «минске», «гомеле»
                base, ending = token[:size], token[size:]
                if ending in self.ENDINGS:
                    hit = self.foreign_exact.get(base) or self.foreign_exact.get(base + 'ь')
                    if hit:
                        return hit
        return None


def metro_names():
    names = set()
    with open(METRO, encoding='utf-8', newline='') as fh:
        for row in csv.DictReader(fh):
            n = norm(row['station'])
            if len(n) >= 6 and n not in CITY_FALSE_FRIENDS:
                names.add(n)
    return sorted(names, key=len, reverse=True)


def query_type(freq: int) -> str:
    return 'ВЧ' if freq >= HF else 'СЧ' if freq >= MF else 'НЧ'


FREQ_CLASS = {'ВЧ': '>=1000', 'СЧ': '100-999', 'НЧ': '<100'}
CAT_TITLES = {'uhod-i-remont': 'уход и ремонт', 'osveshchenie': 'освещение', 'ceny-i-smeta': 'цены и смета',
              'montazh': 'монтаж', 'dizayn-i-idei': 'дизайн и идеи', 'vybor-potolka': 'выбор потолка'}


def region1(exact: int, local: bool, share: float = REGION_SHARE) -> int:
    """Оценка точной частотности в регионе 1 по частотности по России.

    Фразы с Москвой, Подмосковьем, районами и метро почти целиком из региона 1 — берём как есть.
    Остальные — доля REGION_SHARE (допущение до выгрузки Wordstat по региону 1).
    """
    return exact if local else int(exact * share + 0.5)


def ws_key(text: str) -> tuple:
    """Ключ фразы для замера Wordstat: «"!a !b"» без [] не учитывает порядок слов."""
    return tuple(sorted(norm(text).split()))


def exact_form(query: str) -> str:
    return '"' + ' '.join('!' + w for w in query.split()) + '"'


def read_gz_csv(path: pathlib.Path) -> list:
    if not path.exists():
        return []
    with gzip.open(path, 'rt', encoding='utf-8', newline='') as fh:
        reader = csv.reader(fh, delimiter=';')
        next(reader, None)
        return [r for r in reader if r]


def write_gz_csv(path: pathlib.Path, header: list, rows: list) -> None:
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=';', lineterminator='\n')
    w.writerow(header)
    w.writerows(rows)
    with gzip.GzipFile(path, 'wb', mtime=0) as gz:
        gz.write(buf.getvalue().encode('utf-8'))


def update_ws_snapshots(top_csv, measured_csv) -> None:
    """Добавляет выгрузки wordstat_api.py в сжатые снимки experiments/data (без дублей)."""
    for src, dest, header, width in ((top_csv, WS_TOP, ['seed', 'phrase', 'count_ws'], 3),
                                     (measured_csv, WS_EXACT, ['phrase', 'freq_exact_ws'], 2)):
        if not src:
            continue
        rows = {tuple(r[:width - 1]): r for r in read_gz_csv(dest)}
        with open(src, encoding='utf-8-sig', newline='') as fh:
            reader = csv.reader(fh, delimiter=';')
            next(reader, None)
            for r in reader:
                if len(r) == width and r[-1].isdigit():
                    rows[tuple(r[:width - 1])] = r
        dest.parent.mkdir(parents=True, exist_ok=True)
        write_gz_csv(dest, header, sorted(rows.values()))
        print(f'{dest.relative_to(ROOT)}: {len(rows)} строк')


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('src', nargs='?', type=pathlib.Path, default=SNAPSHOT)
    ap.add_argument('--add-top', type=pathlib.Path, help='CSV wordstat_api.py --top → снимок WS_TOP')
    ap.add_argument('--add-measured', type=pathlib.Path, help='CSV wordstat_api.py → снимок WS_EXACT')
    ap.add_argument('--export-unmeasured', type=pathlib.Path, help='куда выписать фразы для замера')
    args = ap.parse_args()
    update_ws_snapshots(args.add_top, args.add_measured)
    measured = {ws_key(p): int(c) for p, c in read_gz_csv(WS_EXACT)}
    to_measure = {}
    # Темы блога (2.12.2): их главные ключи не попадают в коммерческое ядро (каннибализация).
    with open(BLOG, encoding='utf-8', newline='') as fh:
        blog = list(csv.DictReader(fh))
    blog_main = {norm(t['main_keyword']): t for t in blog}
    raw = load_raw(args.src)
    stats = collections.Counter()
    ws_top = read_gz_csv(WS_TOP)
    stats['raw_rows'] = len(raw) + len(ws_top)

    # 1) Уникальные фразы: максимум частотности по источникам, список источников.
    phrases = {}
    for phrase, base, exact, source in raw:
        q = norm(phrase)
        if not q:
            continue
        b, e = int(base or 0), int(exact or 0)
        cur = phrases.setdefault(q, {'base': 0, 'exact': 0, 'sources': set()})
        cur['base'] = max(cur['base'], b)
        cur['exact'] = max(cur['exact'], e)
        cur['sources'].add(source.split(':')[0])
    # Фразы Wordstat «Что искали со словом» по региону 1: базовая частотность — верхняя граница точной.
    for _seed, phrase, count in ws_top:
        q = norm(phrase)
        if not q:
            continue
        cur = phrases.setdefault(q, {'base': 0, 'exact': 0, 'sources': set()})
        cur['ws_base'] = max(cur.get('ws_base', 0), int(count))
        cur['sources'].add('wordstat')
    stats['raw_unique'] = len(phrases)

    # 2) Перестановки слов («потолок натяжной ванная» = «натяжной потолок ванная») — одна фраза.
    #    Wordstat без [] порядок слов не учитывает, поэтому оставляем форму из черновика (она читаемее),
    #    иначе — самую частотную; частотности берём максимальные.
    with open(DRAFT, encoding='utf-8', newline='') as fh:
        draft_forms = {r['query'] for r in csv.DictReader(fh)}
    groups = collections.defaultdict(list)
    for q in phrases:
        groups[tuple(sorted(q.split()))].append(q)
    merged = {}
    for forms in groups.values():
        best = min(forms, key=lambda f: (f not in draft_forms, -phrases[f]['exact'], -phrases[f]['base'], f))
        v = phrases[best]
        v['exact'] = max(phrases[f]['exact'] for f in forms)
        v['base'] = max(phrases[f]['base'] for f in forms)
        v['ws_base'] = max(phrases[f].get('ws_base', 0) for f in forms)
        for f in forms:
            v['sources'] |= phrases[f]['sources']
        merged[best] = v
    stats['dropped_permutations'] = len(phrases) - len(merged)
    phrases = merged

    cities = CityIndex()
    metro = metro_names()
    excluded = collections.Counter()
    excluded_examples = collections.defaultdict(list)
    other_cities = collections.Counter()
    kept, geo_reserve = [], []
    sensitivity = collections.Counter()
    unrecognized = []

    def drop(reason, q):
        excluded[reason] += 1
        if len(excluded_examples[reason]) < 8:
            excluded_examples[reason].append(q)

    for q, v in sorted(phrases.items(), key=lambda kv: (-kv[1]['exact'], kv[0])):
        if not re.search(r'потол|натяжн', q):
            drop('не про потолки', q)
            continue
        reason = next((name for name, rx in NON_TARGET if re.search(rx, q)), None)
        if reason in SERVICE_OK and re.search(SERVICE_OK[reason], q):
            reason = None   # услуга с этим профилем или «от производителя» в рознице — коммерческий спрос
        if not reason and re.search(r'гипсокартон|гкл', q) and not re.search(r'\bили\b|лучше|отлич|разниц|сравн', q):
            reason = 'не про услугу'
        if reason:
            drop(reason, q)
            continue
        if BRANDS.search(q):
            drop('чужие бренды', q)
            continue
        geo_url = next((url for url, rx in GEO_PAGES if re.search(rx, q)), None)
        if not geo_url:
            hit = cities.find(q)
            if hit and hit[1] in cities.moscow_oblast:
                if v['exact'] >= MIN_EXACT:
                    geo_reserve.append((q, 'Подмосковье', hit[1], v))
                drop('Подмосковье без своей страницы (гео-резерв)', q)
                continue
            if hit and hit[0] in cities.FOREIGN:
                drop('другие страны', q)
                continue
            if hit:
                other_cities[hit[1]] += 1
                drop('другие города и регионы', q)
                continue
            station = next((m for m in metro if m in q and re.search(r'(?<![а-я])' + re.escape(m) + r'(?![а-я])', q)), None)
            if station:
                if v['exact'] >= MIN_EXACT:
                    geo_reserve.append((q, 'Москва', station, v))
                drop('районы и метро Москвы без своей страницы (гео-резерв)', q)
                continue
        local = bool(geo_url or re.search(MOSCOW, q))
        est = region1(v['exact'], local)
        ws = measured.get(ws_key(q))
        # Замер Wordstat по региону 1 главнее оценки.
        freq = ws if ws is not None else est
        info_phrase = bool(re.search(INFO, q))
        url = None if info_phrase else geo_url or next(u for u, rx in RULES if re.search(rx, q))
        if url == '/' and not home_ok(q):
            if freq >= MIN_EXACT:
                unrecognized.append((freq, q))
            drop('не распознано: нет страницы в карте (ручная проверка)', q)
            continue
        if not info_phrase and q not in blog_main:
            # Чувствительность объёма коммерческого ядра к допущению о доле региона 1.
            for share in SHARES:
                if region1(v['exact'], local, share) >= MIN_EXACT:
                    sensitivity[share] += 1
        commercial = not info_phrase and q not in blog_main
        if commercial and ws is None and max(v['exact'], v.get('ws_base', 0)) >= MIN_EXACT:
            to_measure[q] = max(v['exact'], v.get('ws_base', 0))
        if freq < MIN_EXACT:
            if ws is not None:
                drop('точная частотность Wordstat в регионе 1 < 5 (замер)', q)
            elif commercial and max(v['exact'], v.get('ws_base', 0)) < MIN_EXACT:
                # Точная по России и базовая по региону 1 — верхние границы точной по региону 1.
                drop('верхняя граница частотности < 5: точная по России и базовая по региону 1 (замер не нужен)', q)
            else:
                drop('точная частотность в регионе 1 < 5 (оценка, информационные фразы)', q)
            continue
        item = {'query': q, 'v': v, 'est': est, 'ws': ws, 'freq': freq}
        if info_phrase:
            item['intent'] = 'информационный'
            item['category'] = next(c for c, rx in BLOG_CATEGORIES if re.search(rx, q))
        else:
            item['intent'] = 'коммерческий'
            item['url'] = url
        kept.append(item)

    # 3) Кластеры и метатеги — из черновика 2.12.1 (по URL), темы блога — из 2.12.2.
    with open(DRAFT, encoding='utf-8', newline='') as fh:
        draft = list(csv.DictReader(fh))
    draft_main = {r['url']: r for r in draft if r['is_main'] == '1'}
    draft_queries = {r['query'] for r in draft}
    blog_stems = [(t['id'], t['category'], t['title'],
                   {stem(w) for w in norm(t['main_keyword'] + ' ' + t['secondary_keywords']).split() if len(w) > 3})
                  for t in blog]

    core, info = [], []
    for item in kept:
        q, v = item['query'], item['v']
        if item['intent'] == 'коммерческий' and q in blog_main:
            # Ключ уже закреплён за статьёй блога — не каннибализируем (check-docs это проверяет).
            t = blog_main[q]
            info.append({'query': q, 'category': t['category'], 'blog_topic': t['id'], 'blog_title': t['title'],
                         'freq_exact_ru': v['exact'], 'freq_base_ru': v['base'], 'freq_region1_est': item['est']})
            continue
        if item['intent'] == 'информационный':
            words = {stem(w) for w in q.split() if len(w) > 3}
            best = max(((len(words & st) / len(words | st), tid, title) for tid, cat, title, st in blog_stems
                        if cat == item['category'] and words), default=(0, '', ''))
            info.append({'query': q, 'category': item['category'],
                         'blog_topic': best[1] if best[0] >= 0.4 else '', 'blog_title': best[2] if best[0] >= 0.4 else '',
                         'freq_exact_ru': v['exact'], 'freq_base_ru': v['base'], 'freq_region1_est': item['est']})
            continue
        qt = query_type(item['freq'])
        core.append({'cluster': draft_main[item['url']]['cluster'], 'query': q, 'query_type': qt,
                     'freq_class_estimate': FREQ_CLASS[qt], 'freq_exact_ws': '' if item['ws'] is None else item['ws'],
                     'freq': item['freq'], 'intent': 'коммерческий',
                     'url': item['url'], 'title': '', 'h1': '', 'description': '', 'is_main': '0',
                     'freq_exact_ru': v['exact'], 'freq_base_ru': v['base'], 'freq_region1_est': item['est'],
                     'source': '; '.join(sorted(v['sources']))})

    # 4) Главный ключ (2.4.1, шаг 6): ключ черновика, если он подтвердился спросом, иначе самая частотная
    #    фраза кластера. Метатеги — из черновика (пересобираются после замера Wordstat).
    by_url = collections.defaultdict(list)
    for r in core:
        by_url[r['url']].append(r)
    main_changes = []
    for url, rows in by_url.items():
        d = draft_main[url]
        main = next((r for r in rows if r['query'] == d['query']), None)
        if main is None:
            main = max(rows, key=lambda r: (r['freq'], -len(r['query'])))
            main_changes.append({'url': url, 'draft': d['query'], 'proposed': main['query']})
        main.update(is_main='1', title=d['title'], h1=d['h1'], description=d['description'])

    order = {u: i for i, (u, _) in enumerate(GEO_PAGES + RULES)}
    draft_order = {r['url']: i for i, r in enumerate(draft)}
    core.sort(key=lambda r: (draft_order.get(r['url'], 999), r['is_main'] != '1', -r['freq'], r['query']))
    with open(OUT, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=HEADER, lineterminator='\n', extrasaction='ignore')
        w.writeheader()
        w.writerows(core)

    info.sort(key=lambda r: (r['category'], r['blog_topic'] == '', r['blog_topic'], -r['freq_region1_est'], r['query']))
    with open(BLOG_OUT, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=BLOG_HEADER, lineterminator='\n')
        w.writeheader()
        w.writerows(info)

    geo_reserve.sort(key=lambda g: (g[1], g[2], -g[3]['exact'], g[0]))
    with open(GEO_OUT, 'w', encoding='utf-8', newline='') as fh:
        w = csv.writer(fh, lineterminator='\n')
        w.writerow(['query', 'area', 'place', 'freq_exact_ru', 'freq_base_ru'])
        for q, area, place, v in geo_reserve:
            w.writerow([q, area, place, v['exact'], v['base']])

    # 5) Цифры для отчёта.
    clusters = []
    for url in sorted(by_url, key=lambda u: draft_order.get(u, 999)):
        rows = by_url[url]
        main = next(r for r in rows if r['is_main'] == '1')
        clusters.append({'url': url, 'cluster': main['cluster'], 'phrases': len(rows),
                         'demand_region1_est': sum(r['freq_region1_est'] for r in rows),
                         'demand_region1': sum(r['freq'] for r in rows),
                         'main': main['query'], 'main_region1_est': main['freq_region1_est'], 'main_region1': main['freq'],
                         'top': max(rows, key=lambda r: r['freq'])['query'],
                         'ВЧ': sum(r['query_type'] == 'ВЧ' for r in rows), 'СЧ': sum(r['query_type'] == 'СЧ' for r in rows),
                         'НЧ': sum(r['query_type'] == 'НЧ' for r in rows)})
    geo_places = collections.defaultdict(lambda: {'phrases': 0, 'freq_exact_ru': 0})
    for q, area, place, v in geo_reserve:
        geo_places[f'{area}: {place}']['phrases'] += 1
        geo_places[f'{area}: {place}']['freq_exact_ru'] += v['exact']
    classes = collections.Counter(r['query_type'] for r in core)
    topics = collections.Counter(r['blog_topic'] for r in info if r['blog_topic'])
    report = {
        'source': 'Bukvarix free API: база Wordstat, базовая и точная «!»-частотность по России; видимость конкурентов Bukvarix /site/',
        'region_share': REGION_SHARE,
        'wordstat': {'top_seeds': len({row[0] for row in ws_top}), 'top_rows': len(ws_top), 'measured_phrases': len(measured),
                     'core_measured': sum(r['freq_exact_ws'] != '' for r in core),
                     'to_measure': len(to_measure)},
        'raw_rows': stats['raw_rows'],
        'raw_unique': stats['raw_unique'],
        'dropped_permutations': stats['dropped_permutations'],
        'excluded': dict(excluded.most_common()),
        'excluded_examples': {k: excluded_examples[k] for k, _ in excluded.most_common()},
        'other_cities_top': dict(other_cities.most_common(20)),
        'core_by_share': {str(k): sensitivity[k] for k in SHARES},
        'core_total': len(core),
        'core_clusters': len(by_url),
        'classes': {k: classes.get(k, 0) for k in ('ВЧ', 'СЧ', 'НЧ')},
        'info_total': len(info),
        'info_by_category': dict(collections.Counter(r['category'] for r in info).most_common()),
        'info_matched_topics': len(topics),
        'info_unmatched_phrases': sum(1 for r in info if not r['blog_topic']),
        'unrecognized_top': [q for _, q in sorted(unrecognized, key=lambda t: (-t[0], t[1]))[:60]],
        'geo_reserve': len(geo_reserve),
        'geo_reserve_places': dict(sorted(geo_places.items(), key=lambda kv: -kv[1]['freq_exact_ru'])),
        'draft_queries_confirmed': len(draft_queries & {r['query'] for r in core}),
        'draft_queries_total': len(draft_queries),
        'pages_without_demand': [u for u in draft_main if u not in by_url],
        'main_changes': main_changes,
        'clusters': clusters,
    }
    if args.export_unmeasured:
        todo = sorted(to_measure, key=lambda q: (-to_measure[q], q))
        args.export_unmeasured.write_text(''.join(exact_form(q) + '\n' for q in todo), encoding='utf-8')
        print(f'без замера (верхняя граница ≥ {MIN_EXACT}): {len(todo)} → {args.export_unmeasured}')
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{OUT.relative_to(ROOT)}: {len(core)} фраз в {len(by_url)} кластерах, классы {dict(classes)}; '
          f'{BLOG_OUT.relative_to(ROOT)}: {len(info)}; гео-резерв: {len(geo_reserve)}')


if __name__ == '__main__':
    main()
