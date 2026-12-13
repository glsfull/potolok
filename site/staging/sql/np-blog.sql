-- Проверка редакционной готовности в форме статьи и при массовом включении.
SET NAMES utf8mb4;

INSERT INTO `oc_event` (code, `trigger`, action, status, sort_order)
SELECT config.code, config.event_trigger, config.action, 1, 0
FROM (
  SELECT 'np_blog_check_add' code, 'admin/controller/blog/article/add/before' event_trigger, 'event/np_blog/checkForm' action
  UNION ALL SELECT 'np_blog_check_edit', 'admin/controller/blog/article/edit/before', 'event/np_blog/checkForm'
  UNION ALL SELECT 'np_blog_check_bulk', 'admin/controller/blog/article/enable/before', 'event/np_blog/checkBulk'
  UNION ALL SELECT 'np_blog_form_error', 'admin/view/blog/article_form/before', 'event/np_blog/showError'
  UNION ALL SELECT 'np_blog_list_error', 'admin/view/blog/article_list/before', 'event/np_blog/showError'
) config
WHERE NOT EXISTS (SELECT 1 FROM `oc_event` existing WHERE existing.code = config.code);

CREATE TABLE IF NOT EXISTS `oc_np_blog_draft` (
  article_id INT NOT NULL,
  image_hints JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (article_id),
  FOREIGN KEY (article_id) REFERENCES `oc_np_article_meta` (article_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
