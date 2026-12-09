-- Очистка стандартных демонстрационных данных ocStore 3.0.3.7.
-- Сверка: upload/install/opencart.sql из тега v3.0.3.7. Для товаров, категорий
-- и блога нужны одновременно ID и исходное время изменения. Записи, которые
-- успели заменить своим контентом, и данные других префиксов сохраняются.
-- В ядре есть таблицы MyISAM: на действующем сайте сначала нужна резервная копия.
SET NAMES utf8mb4;

-- Убираем только исходные настройки магазина из демо-поставки.
UPDATE `oc_setting` SET value = 'Натяжные потолки'
  WHERE code = 'config' AND `key` IN ('config_name', 'config_owner', 'config_meta_title')
    AND value = 'Ваш магазин';
UPDATE `oc_setting` SET value = ''
  WHERE code = 'config' AND (`key`, value) IN (
    ('config_meta_description', 'Мой магазин'), ('config_address', 'Адрес'),
    ('config_telephone', '123456789'), ('config_email', 'demo@opencart.com')
  );

CREATE TEMPORARY TABLE np_demo_product (id INT PRIMARY KEY);
INSERT INTO np_demo_product
  SELECT `product_id` FROM `oc_product` WHERE `product_id` NOT IN (SELECT product_id FROM `oc_order_product`)
  AND (`product_id`, `date_modified`) IN (
    (28, '2011-09-30 01:05:39'), (29, '2011-09-30 01:06:08'), (30, '2011-09-30 01:05:23'),
    (31, '2011-09-30 01:06:00'), (32, '2011-09-30 01:07:22'), (33, '2011-09-30 01:06:29'),
    (34, '2011-09-30 01:07:17'), (35, '2011-09-30 01:06:17'), (36, '2011-09-30 01:07:12'),
    (40, '2011-09-30 01:06:53'), (41, '2011-09-30 01:06:44'), (42, '2017-07-26 22:30:20'),
    (43, '2011-09-30 01:05:46'), (44, '2011-09-30 01:05:53'), (45, '2011-09-15 22:22:01'),
    (46, '2011-09-30 01:06:39'), (47, '2011-09-30 01:05:28'), (48, '2011-09-30 01:07:06'),
    (49, '2011-09-30 01:06:23')
  );

CREATE TEMPORARY TABLE np_demo_category (id INT PRIMARY KEY);
INSERT INTO np_demo_category
  SELECT `category_id` FROM `oc_category` WHERE (`category_id`, `date_modified`) IN (
    (17, '2017-07-26 22:20:22'), (18, '2011-05-30 12:13:55'), (20, '2017-07-26 16:50:08'),
    (24, '2011-05-30 12:15:18'), (25, '2011-05-30 12:14:55'), (26, '2010-08-22 06:31:45'),
    (27, '2010-08-22 06:32:15'), (28, '2010-08-22 06:32:46'), (29, '2010-08-22 06:32:39'),
    (30, '2010-08-22 06:33:00'), (31, '2010-08-22 06:33:06'), (32, '2010-08-22 06:33:12'),
    (33, '2017-07-26 21:59:42'), (34, '2011-05-30 12:15:31'), (35, '2010-09-18 14:02:42'),
    (36, '2010-09-18 14:02:55'), (37, '2011-04-22 01:55:08'), (38, '2010-09-18 14:03:51'),
    (39, '2011-04-22 01:55:20'), (40, '2010-09-18 14:05:36'), (41, '2011-04-22 01:55:30'),
    (42, '2010-11-07 20:31:04'), (43, '2011-04-22 01:55:40'), (44, '2010-11-07 20:30:55'),
    (45, '2011-04-26 08:52:11'), (46, '2011-04-26 08:52:23'), (47, '2010-11-07 11:13:16'),
    (48, '2010-11-07 11:13:33'), (49, '2010-11-07 11:14:04'), (50, '2011-04-22 01:16:01'),
    (51, '2011-04-22 01:16:13'), (52, '2011-04-22 01:54:57'), (53, '2011-04-22 01:14:36'),
    (54, '2011-04-22 01:16:50'), (55, '2010-11-08 10:31:32'), (56, '2011-04-22 01:16:37'),
    (57, '2011-05-30 12:15:05'), (58, '2011-05-08 13:44:16')
  );

CREATE TEMPORARY TABLE np_demo_article (id INT PRIMARY KEY);
INSERT INTO np_demo_article
  SELECT `article_id` FROM `oc_article` WHERE (`article_id`, `date_modified`) IN (
    (120, '2015-06-29 09:35:55'), (123, '2015-06-29 09:03:48'), (124, '2015-06-29 10:11:50'),
    (125, '0000-00-00 00:00:00')
  );

CREATE TEMPORARY TABLE np_demo_blog_category (id INT PRIMARY KEY);
INSERT INTO np_demo_blog_category
  SELECT `blog_category_id` FROM `oc_blog_category` WHERE (`blog_category_id`, `date_modified`) IN (
    (69, '2015-06-18 09:15:42'), (70, '2015-06-18 09:16:41'), (71, '2015-06-18 09:15:58')
  );

-- Категория с рабочим товаром, статьёй или потомком остаётся доступной.
CREATE TEMPORARY TABLE np_demo_keep_category (id INT PRIMARY KEY);
INSERT IGNORE INTO np_demo_keep_category
  SELECT path.path_id FROM `oc_category_path` path
  WHERE path.category_id NOT IN (SELECT id FROM np_demo_category);
INSERT IGNORE INTO np_demo_keep_category
  SELECT path.path_id FROM `oc_product_to_category` relation
  JOIN `oc_category_path` path ON path.category_id = relation.category_id
  WHERE relation.product_id NOT IN (SELECT id FROM np_demo_product);
DELETE FROM np_demo_category WHERE id IN (SELECT id FROM np_demo_keep_category);

CREATE TEMPORARY TABLE np_demo_keep_blog_category (id INT PRIMARY KEY);
INSERT IGNORE INTO np_demo_keep_blog_category
  SELECT path.path_id FROM `oc_blog_category_path` path
  WHERE path.blog_category_id NOT IN (SELECT id FROM np_demo_blog_category);
INSERT IGNORE INTO np_demo_keep_blog_category
  SELECT path.path_id FROM `oc_article_to_blog_category` relation
  JOIN `oc_blog_category_path` path ON path.blog_category_id = relation.blog_category_id
  WHERE relation.article_id NOT IN (SELECT id FROM np_demo_article);
DELETE FROM np_demo_blog_category WHERE id IN (SELECT id FROM np_demo_keep_blog_category);

CREATE TEMPORARY TABLE np_demo_manufacturer (id INT PRIMARY KEY);
INSERT INTO np_demo_manufacturer
  SELECT manufacturer_id FROM `oc_manufacturer`
  WHERE (manufacturer_id, name) IN ((5, 'HTC'), (6, 'Palm'), (7, 'Hewlett-Packard'),
                                    (8, 'Apple'), (9, 'Canon'), (10, 'Sony'))
    AND image LIKE 'catalog/demo/%'
    AND manufacturer_id NOT IN (
      SELECT manufacturer_id FROM `oc_product` WHERE product_id NOT IN (SELECT id FROM np_demo_product)
    );

CREATE TEMPORARY TABLE np_demo_coupon (id INT PRIMARY KEY);
INSERT INTO np_demo_coupon
  SELECT coupon_id FROM `oc_coupon`
  WHERE (coupon_id, name, code, date_added) IN
    ((4, '-10% Discount', '2222', '2009-01-27 13:55:03'),
     (5, 'Free Shipping', '3333', '2009-03-14 21:13:53'),
     (6, '-10.00 Discount', '1111', '2009-03-14 21:15:18'))
    AND status = 0 AND coupon_id NOT IN (SELECT coupon_id FROM `oc_coupon_history`);

CREATE TEMPORARY TABLE np_demo_module (id INT PRIMARY KEY, code VARCHAR(64) NOT NULL);
INSERT INTO np_demo_module
  SELECT module_id, CONCAT(code, '.', module_id) FROM `oc_module`
  WHERE ((module_id, name, code) IN ((27, 'Home Page', 'slideshow'), (29, 'Home Page', 'carousel'),
           (30, 'Category', 'banner'), (31, 'Banner 1', 'banner'))
         AND setting LIKE CONCAT('%"banner_id":"', CASE module_id WHEN 27 THEN '7' WHEN 29 THEN '8' ELSE '6' END, '"%'))
     OR (module_id = 28 AND name = 'Home Page' AND code = 'featured'
         AND setting LIKE '%"product":["43","40","42","30"]%')
     OR (module_id = 33 AND name = 'Рекомендуемые статьи' AND code = 'blog_featured'
         AND setting LIKE '%"article":["120","123","125","124"]%');
DELETE FROM `oc_layout_module` WHERE code IN (SELECT code FROM np_demo_module);
DELETE FROM `oc_module` WHERE module_id IN (SELECT id FROM np_demo_module);

CREATE TEMPORARY TABLE np_demo_banner (id INT PRIMARY KEY);
INSERT INTO np_demo_banner
  SELECT banner_id FROM `oc_banner`
  WHERE (banner_id, name) IN ((6, 'HP Products'), (7, 'Home Page Slideshow'), (8, 'Manufacturers'))
    AND banner_id NOT IN (SELECT banner_id FROM `oc_banner_image` WHERE image NOT LIKE 'catalog/demo/%');
DELETE FROM `oc_banner_image` WHERE banner_id IN (SELECT id FROM np_demo_banner);
DELETE FROM `oc_banner` WHERE banner_id IN (SELECT id FROM np_demo_banner);

-- На production ID 3–6 уже использованы страницами проекта; на чистой установке
-- распознаём исходные короткие тексты и удаляем только эти описания.
DELETE FROM `oc_information_description`
  WHERE (information_id, language_id, title) IN
    ((3, 1, 'Политика безопасности'), (4, 1, 'О нас'), (5, 1, 'Условия соглашения'), (6, 1, 'Информация о доставке'),
     (3, 2, 'Privacy Policy'), (4, 2, 'About Us'), (5, 2, 'Terms &amp; Conditions'), (6, 2, 'Delivery Information'))
    AND meta_title = '' AND meta_h1 = ''
    AND REPLACE(REPLACE(REPLACE(description, CHAR(13), ''), CHAR(10), ''), CHAR(9), '') IN
      (CONCAT('&lt;p&gt;', title, '&lt;/p&gt;'), CONCAT('&lt;p&gt;', title, '&lt;br&gt;&lt;/p&gt;'),
       '&lt;p&gt;Terms &amp;amp; Conditions&lt;br&gt;&lt;/p&gt;');
CREATE TEMPORARY TABLE np_demo_information (id INT PRIMARY KEY);
INSERT INTO np_demo_information
  SELECT information_id FROM `oc_information` WHERE information_id IN (3, 4, 5, 6)
    AND information_id NOT IN (SELECT information_id FROM `oc_information_description`);

-- product
DELETE FROM `oc_product_attribute` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_description` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_discount` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_filter` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_image` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_option_value` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_option` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_recurring` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_related` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_reward` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_special` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_to_category` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_to_download` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_to_layout` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_to_store` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_review` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_coupon_product` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_cart` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_article_related_product` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_related_article` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_related_wb` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_related_mn` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_googleshopping_product` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_googleshopping_product_status` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_googleshopping_product_target` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product_related` WHERE `related_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_product` WHERE `product_id` IN (SELECT id FROM np_demo_product);
DELETE FROM `oc_seo_url` WHERE query IN (SELECT CONCAT('product_id=', id) FROM np_demo_product);

-- Атрибуты и опции примеров удаляем, когда имена исходные и рабочие товары их не используют.
CREATE TEMPORARY TABLE np_demo_attribute (id INT PRIMARY KEY);
INSERT INTO np_demo_attribute
  SELECT attribute_id FROM `oc_attribute_description`
  WHERE attribute_id BETWEEN 1 AND 11
    AND attribute_id NOT IN (SELECT attribute_id FROM `oc_product_attribute`)
  GROUP BY attribute_id
  HAVING MIN(name = CASE attribute_id
    WHEN 1 THEN 'Description' WHEN 2 THEN 'No. of Cores' WHEN 3 THEN 'Clockspeed'
    ELSE CONCAT('test ', attribute_id - 3) END) = 1;
DELETE FROM `oc_attribute_description` WHERE attribute_id IN (SELECT id FROM np_demo_attribute);
DELETE FROM `oc_attribute` WHERE attribute_id IN (SELECT id FROM np_demo_attribute);

CREATE TEMPORARY TABLE np_demo_attribute_group (id INT PRIMARY KEY);
INSERT INTO np_demo_attribute_group
  SELECT attribute_group_id FROM `oc_attribute_group_description`
  WHERE attribute_group_id BETWEEN 3 AND 6
    AND attribute_group_id NOT IN (SELECT attribute_group_id FROM `oc_attribute`)
  GROUP BY attribute_group_id
  HAVING MIN(name = ELT(attribute_group_id - 2, 'Memory', 'Technical', 'Motherboard', 'Processor')) = 1;
DELETE FROM `oc_attribute_group_description` WHERE attribute_group_id IN (SELECT id FROM np_demo_attribute_group);
DELETE FROM `oc_attribute_group` WHERE attribute_group_id IN (SELECT id FROM np_demo_attribute_group);

CREATE TEMPORARY TABLE np_demo_option (id INT PRIMARY KEY);
INSERT INTO np_demo_option
  SELECT option_id FROM `oc_option_description`
  WHERE option_id IN (1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12)
    AND option_id NOT IN (SELECT option_id FROM `oc_product_option`)
    AND option_id NOT IN (
      SELECT option_id FROM `oc_option_value`
      WHERE image <> '' OR (option_value_id, option_id) NOT IN (
        (31, 1), (32, 1), (43, 1), (23, 2), (24, 2), (44, 2), (45, 2),
        (39, 5), (40, 5), (41, 5), (42, 5), (46, 11), (47, 11), (48, 11)
      )
    )
    AND option_id NOT IN (
      SELECT option_id FROM `oc_option_value_description`
      WHERE (option_value_id, name) NOT IN (
        (31, 'Medium'), (32, 'Small'), (43, 'Large'), (23, 'Checkbox 1'), (24, 'Checkbox 2'),
        (44, 'Checkbox 3'), (45, 'Checkbox 4'), (39, 'Red'), (40, 'Blue'), (41, 'Green'),
        (42, 'Yellow'), (46, 'Small'), (47, 'Medium'), (48, 'Large')
      )
    )
  GROUP BY option_id
  HAVING MIN(name = ELT(option_id, 'Radio', 'Checkbox', '', 'Text', 'Select', 'Textarea', 'File',
                        'Date', 'Time', 'Date &amp; Time', 'Size', 'Delivery Date')) = 1;
DELETE FROM `oc_option_value_description` WHERE option_id IN (SELECT id FROM np_demo_option);
DELETE FROM `oc_option_value` WHERE option_id IN (SELECT id FROM np_demo_option);
DELETE FROM `oc_option_description` WHERE option_id IN (SELECT id FROM np_demo_option);
DELETE FROM `oc_option` WHERE option_id IN (SELECT id FROM np_demo_option);

-- category
DELETE FROM `oc_category_description` WHERE `category_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_category_filter` WHERE `category_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_category_path` WHERE `category_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_category_to_layout` WHERE `category_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_category_to_store` WHERE `category_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_product_to_category` WHERE `category_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_coupon_category` WHERE `category_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_googleshopping_category` WHERE `category_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_category_path` WHERE `path_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_category` WHERE `category_id` IN (SELECT id FROM np_demo_category);
DELETE FROM `oc_seo_url` WHERE query IN (SELECT CONCAT('category_id=', id) FROM np_demo_category);

-- article
DELETE FROM `oc_article_description` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_image` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_related` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_related_mn` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_related_product` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_related_wb` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_to_blog_category` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_to_download` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_to_layout` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_to_store` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_product_related_article` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_review_article` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article_related` WHERE `related_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_article` WHERE `article_id` IN (SELECT id FROM np_demo_article);
DELETE FROM `oc_seo_url` WHERE query IN (SELECT CONCAT('article_id=', id) FROM np_demo_article);

-- blog_category
DELETE FROM `oc_blog_category_description` WHERE `blog_category_id` IN (SELECT id FROM np_demo_blog_category);
DELETE FROM `oc_blog_category_path` WHERE `blog_category_id` IN (SELECT id FROM np_demo_blog_category);
DELETE FROM `oc_blog_category_to_layout` WHERE `blog_category_id` IN (SELECT id FROM np_demo_blog_category);
DELETE FROM `oc_blog_category_to_store` WHERE `blog_category_id` IN (SELECT id FROM np_demo_blog_category);
DELETE FROM `oc_article_to_blog_category` WHERE `blog_category_id` IN (SELECT id FROM np_demo_blog_category);
DELETE FROM `oc_blog_category_path` WHERE `path_id` IN (SELECT id FROM np_demo_blog_category);
DELETE FROM `oc_article_related_wb` WHERE `category_id` IN (SELECT id FROM np_demo_blog_category);
DELETE FROM `oc_product_related_wb` WHERE `category_id` IN (SELECT id FROM np_demo_blog_category);
DELETE FROM `oc_blog_category` WHERE `blog_category_id` IN (SELECT id FROM np_demo_blog_category);
DELETE FROM `oc_seo_url` WHERE query IN (SELECT CONCAT('blog_category_id=', id) FROM np_demo_blog_category);

-- manufacturer
DELETE FROM `oc_manufacturer_description` WHERE `manufacturer_id` IN (SELECT id FROM np_demo_manufacturer);
DELETE FROM `oc_manufacturer_to_layout` WHERE `manufacturer_id` IN (SELECT id FROM np_demo_manufacturer);
DELETE FROM `oc_manufacturer_to_store` WHERE `manufacturer_id` IN (SELECT id FROM np_demo_manufacturer);
DELETE FROM `oc_product_related_mn` WHERE `manufacturer_id` IN (SELECT id FROM np_demo_manufacturer);
DELETE FROM `oc_article_related_mn` WHERE `manufacturer_id` IN (SELECT id FROM np_demo_manufacturer);
DELETE FROM `oc_manufacturer` WHERE `manufacturer_id` IN (SELECT id FROM np_demo_manufacturer);
DELETE FROM `oc_seo_url` WHERE query IN (SELECT CONCAT('manufacturer_id=', id) FROM np_demo_manufacturer);

-- coupon
DELETE FROM `oc_coupon_category` WHERE `coupon_id` IN (SELECT id FROM np_demo_coupon);
DELETE FROM `oc_coupon_product` WHERE `coupon_id` IN (SELECT id FROM np_demo_coupon);
DELETE FROM `oc_coupon` WHERE `coupon_id` IN (SELECT id FROM np_demo_coupon);

CREATE TEMPORARY TABLE np_demo_voucher_theme (id INT PRIMARY KEY);
INSERT INTO np_demo_voucher_theme
  SELECT voucher_theme_id FROM `oc_voucher_theme`
  WHERE (voucher_theme_id, image) IN ((6, 'catalog/demo/apple_logo.jpg'),
    (7, 'catalog/demo/gift-voucher-birthday.jpg'), (8, 'catalog/demo/canon_eos_5d_2.jpg'))
    AND voucher_theme_id NOT IN (SELECT voucher_theme_id FROM `oc_voucher`)
    AND voucher_theme_id NOT IN (SELECT voucher_theme_id FROM `oc_order_voucher`);
DELETE FROM `oc_voucher_theme_description` WHERE voucher_theme_id IN (SELECT id FROM np_demo_voucher_theme);
DELETE FROM `oc_voucher_theme` WHERE voucher_theme_id IN (SELECT id FROM np_demo_voucher_theme);

-- information
UPDATE `oc_setting` SET value = '0'
  WHERE code = 'config' AND `key` IN ('config_account_id', 'config_checkout_id',
                                      'config_affiliate_id', 'config_return_id')
    AND value IN (SELECT CAST(id AS CHAR) FROM np_demo_information);
DELETE FROM `oc_information_to_layout` WHERE `information_id` IN (SELECT id FROM np_demo_information);
DELETE FROM `oc_information_to_store` WHERE `information_id` IN (SELECT id FROM np_demo_information);
DELETE FROM `oc_information` WHERE `information_id` IN (SELECT id FROM np_demo_information);
DELETE FROM `oc_seo_url` WHERE query IN (SELECT CONCAT('information_id=', id) FROM np_demo_information);
