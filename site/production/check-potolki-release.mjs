#!/usr/bin/env node
// Проверка опубликованной темы на главной, её прямом маршруте и на общих шаблонах ocStore.
import { pathToFileURL } from 'node:url';
import { PAGES } from './pages/pages.mjs';

const routes = [
  '/',
  '/index.php?route=common/home',
  '/index.php?route=information/contact',
  ...PAGES.map(({ id }) => `/index.php?route=information/information&information_id=${id}`),
];

export async function checkPotolkiRelease(origin, version, request = fetch, paths = routes) {
  const stylesheet = `catalog/view/theme/potolki/stylesheet/potolki.css?v=${version}`;
  const problems = [];
  for (const path of paths) {
    try {
      const response = await request(new URL(path, origin));
      const html = await response.text();
      if (!response.ok) {
        problems.push(`${path}: HTTP ${response.status}`);
      } else if (!html.includes(`href="${stylesheet}"`)) {
        problems.push(`${path}: не подключена версия темы ${version}`);
      } else if (!/<div class="np-bar__contacts">[\s\S]*?class="np-msg np-msg--tg"[\s\S]*?class="np-msg np-msg--wa"[\s\S]*?<button class="np-burger"/.test(html)) {
        problems.push(`${path}: в мобильной строке шапки нет обоих мессенджеров перед меню`);
      }
    } catch (error) {
      problems.push(`${path}: ${error.message}`);
    }
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , origin, version] = process.argv;
  if (!origin || !/^[0-9a-f]{10}$/.test(version ?? '')) {
    console.error('Укажите адрес HTTPS и 10 знаков версии темы из stamp-assets.mjs.');
    process.exitCode = 2;
  } else {
    const problems = await checkPotolkiRelease(origin, version);
    if (problems.length) {
      console.error(problems.join('\n'));
      process.exitCode = 1;
    } else {
      console.log(`Тема ${version} и мобильная шапка проверены на ${routes.length} маршрутах.`);
    }
  }
}
