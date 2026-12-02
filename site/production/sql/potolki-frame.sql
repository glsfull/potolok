-- =============================================================================
-- Витрина боевого сайта на default + дочерняя тема potolki (задача #9, этап 2).
-- Применяет site/production/sql.sh: `oc_ → префикс из config.php (на боевом — potolki_).
--
-- 1. Данные магазина вместо демо-значений ocStore («Ваш магазин», «Адрес», 123456789):
--    те же, что на заглушке (site/stub/private/settings.php), title и description главной —
--    из ТЗ 2.4 (таблица метатегов, строка «Главная»). Бренд — «Натяжные потолки» рядом
--    с доменом natyazhnyye-potolki.ru (решение заказчика 02.12.2026: прежнее рабочее название
--    на сайте не используется). E-mail магазина (config_email — на него ocStore шлёт письма
--    формы «Контакты» и заявки api/np/lead) не трогаем.
-- 2. С макета «Главная» (layout_id = 1) снимаются демо-модули слайд-шоу, «Рекомендуемые» и
--    карусель логотипов: главная potolki (template/common/home.twig) свои блоки выводит сама.
--    Сами модули остаются в «Расширения → Модули» — их можно вернуть в макет из админки.
-- Повторный запуск ничего не меняет.
-- =============================================================================

SET NAMES utf8mb4;

UPDATE `oc_setting` SET `value` = 'Натяжные потолки — natyazhnyye-potolki.ru'
  WHERE `store_id` = 0 AND `code` = 'config' AND `key` = 'config_name';
UPDATE `oc_setting` SET `value` = 'Натяжные потолки'
  WHERE `store_id` = 0 AND `code` = 'config' AND `key` = 'config_owner';
UPDATE `oc_setting` SET `value` = 'Москва, ул. Люблинская, д. 141'
  WHERE `store_id` = 0 AND `code` = 'config' AND `key` = 'config_address';
UPDATE `oc_setting` SET `value` = '+7 (996) 977-18-43'
  WHERE `store_id` = 0 AND `code` = 'config' AND `key` = 'config_telephone';
UPDATE `oc_setting` SET `value` = 'Пн–Пт с 9:00 до 18:00, сб и вс — выходные'
  WHERE `store_id` = 0 AND `code` = 'config' AND `key` = 'config_open';
UPDATE `oc_setting` SET `value` = 'Натяжные потолки в Москве от 319 ₽/м² — монтаж за 1 день, гарантия'
  WHERE `store_id` = 0 AND `code` = 'config' AND `key` = 'config_meta_title';
UPDATE `oc_setting` SET `value` = 'Натяжные потолки в Москве под ключ: бесплатный замер, цена в договоре, гарантия. Шоурум на Люблинской, 141.'
  WHERE `store_id` = 0 AND `code` = 'config' AND `key` = 'config_meta_description';

DELETE FROM `oc_layout_module`
  WHERE `layout_id` = 1 AND (`code` LIKE 'slideshow.%' OR `code` LIKE 'featured.%' OR `code` LIKE 'carousel.%');

-- Сайт только на русском (ТЗ). ocStore выбирает язык витрины по заголовку браузера Accept-Language:
-- посетитель с английским браузером получал английские названия страниц «Информации» в подвале рядом
-- с русской шапкой. Выключенный язык витрина не предлагает (getLanguages() — только status = 1);
-- язык по умолчанию и язык админки — ru-ru, сам английский пакет не удаляется.
UPDATE `oc_language` SET `status` = 0 WHERE `code` = 'en-gb';
