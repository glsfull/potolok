# Staging ocStore (этап 2). Создан site/staging/install.sh из site/staging/server/files/np-htaccess.tpl.
# Каталог лежит внутри веб-корня заглушки: правила заглушки (https, CSP, запрет служебных файлов)
# наследуются, ниже — то, что ocStore нужно иначе.

# Весь стенд — за Basic-auth (ТЗ 2.7.1, флажок F2, критерий 5).
AuthType Basic
AuthName "potolki staging"
AuthUserFile __HTPASSWD__
Require valid-user

Options +FollowSymlinks -Indexes
DirectoryIndex index.php
ErrorDocument 404 default

# Шаблоны, логи и настройки ocStore не отдаём.
<FilesMatch "(?i)((\.tpl|\.twig|\.ini|\.log|(?<!robots)\.txt))">
  Require all denied
</FilesMatch>

<IfModule mod_headers.c>
  # CSP заглушки рассчитана на статичные страницы без inline-скриптов; ocStore и модули
  # используют inline-скрипты. Боевую CSP для ocStore настраиваем на этапе 3 (ТЗ 2.2.6).
  Header always unset Content-Security-Policy
  # Стенд не индексируется даже при утечке пароля.
  Header always set X-Robots-Tag "noindex, nofollow"
  # Родительский FilesMatch задаёт no-cache для PHP. Выгрузки CRM также требуют no-store.
  Header always set Cache-Control "private, no-store" "expr=%{REQUEST_METHOD} == 'POST' && %{QUERY_STRING} =~ m#(^|&)section=export(&|$)#"
  Header always set Cache-Control "private, no-store" "expr=%{QUERY_STRING} =~ m#(^|&)route=extension(?:/|%2[fF])module(?:/|%2[fF])np_crm(/|%2[fF]|&|$)#"
  Header always set Cache-Control "private, no-store" "expr=%{REQUEST_URI} =~ m#/api/np/crm/# || %{QUERY_STRING} =~ m#(^|&)route=api(?:/|%2[fF])np(?:/|%2[fF])crm(?:/|%2[fF])#"
</IfModule>

# ЧПУ ocStore (из штатного .htaccess.txt, RewriteBase — каталог стенда).
RewriteEngine On
RewriteBase __REWRITE_BASE__
RewriteCond %{HTTPS} !=on
RewriteCond %{HTTP:X-Forwarded-Proto} !=https
RewriteRule ^ https://%{HTTP_HOST}%{REQUEST_URI} [R=301,L]
RewriteCond %{QUERY_STRING} ^(.*)&?page=1$
RewriteRule ^(.*)/?$ __REWRITE_BASE__$1?%1 [R=301,L]
RewriteRule ^sitemap.xml$ index.php?route=extension/feed/google_sitemap [L]
RewriteRule ^api/np/crm/(deals|deal|visits|visit)/?$ index.php?route=api/np/crm/$1 [L,QSA]
RewriteRule ^system/storage/(.*) index.php?route=error/not_found [L]
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteCond %{REQUEST_URI} !.*\.(ico|gif|jpg|jpeg|png|webp|svg|js|css|woff2?)$
RewriteRule ^([^?]*) index.php?_route_=$1 [L,QSA]

# PHP в каталоге картинок не выполняется (ТЗ 2.2.6) — см. image/.htaccess.
