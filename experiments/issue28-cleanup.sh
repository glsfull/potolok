#!/usr/bin/env bash
# Проверяет обе миграции этапа 4 на отдельной временной базе MySQL/MariaDB.
# OCSTORE_FIXTURE=/tmp/ocstore/upload/install/opencart.sql \
#   MYSQL_BIN=mariadb experiments/issue28-cleanup.sh --socket=/tmp/mysql.sock -u root
set -euo pipefail

: "${OCSTORE_FIXTURE:?укажите upload/install/opencart.sql из тега ocStore v3.0.3.7}"
root="$(cd "$(dirname "$0")/.." && pwd)"
client=("${MYSQL_BIN:-mysql}" "$@" --batch --skip-column-names --default-character-set=utf8mb4)
db="potolok_stage4_test_$$"
"${client[@]}" -e "CREATE DATABASE \`$db\`"
trap '"${client[@]}" -e "DROP DATABASE \`$db\`"' EXIT

{
  printf "SET SESSION sql_mode='NO_ENGINE_SUBSTITUTION';\n"
  sed '/^--/d; s/`oc_/`qa_/g' "$OCSTORE_FIXTURE"
} | "${client[@]}" "$db"
sed 's/`oc_/`qa_/g' "$root/site/staging/sql/np-schema.sql" | "${client[@]}" "$db"

"${client[@]}" "$db" <<'SQL'
SET SESSION sql_mode='NO_ENGINE_SUBSTITUTION';
CREATE TABLE old_product LIKE qa_product;
INSERT INTO old_product SELECT * FROM qa_product WHERE product_id=40;
UPDATE qa_product SET date_modified='2026-12-09 00:00:00', image='catalog/working.jpg' WHERE product_id=42;
DELETE FROM qa_product_option_value WHERE product_id=42 AND option_id<>1;
DELETE FROM qa_product_option WHERE product_id=42 AND option_id<>1;
UPDATE qa_article SET date_modified='2026-12-09 00:00:00' WHERE article_id=123;
UPDATE qa_category_description SET name='Рабочая категория' WHERE category_id=17 AND language_id=1;
UPDATE qa_category SET date_modified='2026-12-09 00:00:00' WHERE category_id=17;
UPDATE qa_option_description SET name='Рабочая опция' WHERE option_id=4 AND language_id=1;
UPDATE qa_setting SET value='alerts@example.test' WHERE code='config' AND `key`='config_email';
UPDATE qa_information_description SET title='Рабочая статья', meta_title='Рабочий заголовок',
  description='Рабочий текст. <a href=&quot;/prototip/3d/ceiling-3d/&quot;>3D-примерочная (демо)</a>.'
  WHERE information_id=4 AND language_id=1;
INSERT INTO qa_np_crm_crew (name, capacity_m2_day, sort)
  VALUES ('Бригада 1 (заполнить)', 40, 10), ('Рабочая бригада', 40, 10);
INSERT INTO qa_np_lead (lead_id, uuid, type, form_id, status, comment) VALUES
  (1, '00000000-0000-0000-0000-000000000001', 'zamer', 'zamer', 'new', 'ТЕСТ #19 (hero). Не перезванивать.'),
  (2, '00000000-0000-0000-0000-000000000002', 'zamer', 'zamer', 'new', 'Нужен замер'),
  (3, '00000000-0000-0000-0000-000000000003', 'zamer', 'question', 'new', 'ТЕСТ #19 (hero). Не перезванивать.');
INSERT INTO qa_np_lead_event (lead_id, type) VALUES (1, 'created'), (2, 'created');
INSERT INTO qa_np_lead_queue (lead_id, channel) VALUES (1, 'email'), (2, 'email');
SQL

for run in 1 2; do
  for migration in site/staging/sql/remove-ocstore-demo.sql site/production/sql/stage-4.sql; do
    sed 's/`oc_/`qa_/g' "$root/$migration" | "${client[@]}" "$db"
  done
  actual="$("${client[@]}" "$db" <<'SQL'
SELECT GROUP_CONCAT(product_id ORDER BY product_id) FROM qa_product;
SELECT GROUP_CONCAT(article_id ORDER BY article_id) FROM qa_article;
SELECT COUNT(*) FROM qa_category_description WHERE category_id=17 AND name='Рабочая категория';
SELECT COUNT(*) FROM qa_manufacturer WHERE manufacturer_id NOT IN (SELECT manufacturer_id FROM qa_product);
SELECT COUNT(*) FROM qa_banner;
SELECT COUNT(*) FROM qa_coupon;
SELECT COUNT(*) FROM qa_voucher_theme;
SELECT GROUP_CONCAT(option_id ORDER BY option_id) FROM qa_option;
SELECT COUNT(*) FROM qa_information;
SELECT COUNT(*) FROM qa_information_description WHERE title='Рабочая статья' AND meta_title='Рабочий заголовок'
  AND description='Рабочий текст. <a href=&quot;potolok-v-razreze/&quot;>«Потолок в разрезе»</a>.';
SELECT GROUP_CONCAT(lead_id ORDER BY lead_id) FROM qa_np_lead;
SELECT GROUP_CONCAT(lead_id ORDER BY lead_id) FROM qa_np_lead_event;
SELECT GROUP_CONCAT(lead_id ORDER BY lead_id) FROM qa_np_lead_queue;
SELECT GROUP_CONCAT(name) FROM qa_np_crm_crew;
SELECT GROUP_CONCAT(product_id ORDER BY product_id) FROM old_product;
SELECT GROUP_CONCAT(CONCAT(`key`,'=',value) ORDER BY `key`) FROM qa_setting
  WHERE code='config' AND `key` IN ('config_telephone', 'config_email', 'config_meta_description', 'config_name');
SQL
)"
  expected="$(printf '%s\n' 42 123 1 0 0 0 0 1,4 1 1 2,3 2 2 'Рабочая бригада' 40 \
    'config_email=alerts@example.test,config_meta_description=,config_name=Натяжные потолки,config_telephone=')"
  if [ "$actual" != "$expected" ]; then
    diff -u <(printf '%s\n' "$expected") <(printf '%s\n' "$actual")
    exit 1
  fi
  echo "Прогон $run: демо очищено, рабочие записи и чужой префикс сохранены"
done
