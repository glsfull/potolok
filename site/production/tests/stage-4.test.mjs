import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PAGES, pageHref } from '../pages/pages.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (file) => readFileSync(file, 'utf8');

function world(t) {
  const home = mkdtempSync(join(tmpdir(), 'potolok-stage-4-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, 'bin');
  mkdirSync(bin);
  return {
    home,
    command(script, vars = {}) {
      return spawnSync('bash', [join(root, script)], {
        cwd: root,
        env: {
          ...process.env,
          PATH: [bin, process.env.PATH].join(delimiter),
          SSH_CMD: `env HOME=${home} bash -c`,
          ...vars,
        },
        encoding: 'utf8',
      });
    },
  };
}

test('рабочая 3D-сцена публикуется отдельно, со своими файлами и адресами страниц ocStore', (t) => {
  const w = world(t);
  mkdirSync(join(w.home, 'system/storage'), { recursive: true });
  writeFileSync(join(w.home, 'config.php'), "<?php define('HTTP_SERVER', 'https://natyazhnyye-potolki.ru/');");
  const run = () => w.command('site/production/scene.sh');
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  const dest = join(w.home, 'potolok-v-razreze');
  const html = read(join(dest, 'index.html'));
  assert.match(html, /<body data-storefront>/);
  assert.match(html, /<head>\s*<script>[^<]+get\('embedded'\) === '1'[^<]+classList\.add\('is-embedded'\);<\/script>/);
  assert.match(html, /<style>\.is-embedded \.hero \{ display: none; \}<\/style>/);
  assert.doesNotMatch(html, /noindex/i);
  const sceneUrl = 'https://natyazhnyye-potolki.ru/potolok-v-razreze/';
  assert.ok(html.slice(0, 4096).includes(`rel="canonical" href="${sceneUrl}"`));
  const crumbs = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)</)[1]);
  assert.equal(crumbs['@type'], 'BreadcrumbList');
  assert.equal(crumbs.itemListElement[1].item, sceneUrl);
  const sceneCount = () => {
    const result = spawnSync('php', ['experiments/scene-sitemap.php', w.home], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const urls = result.stdout.trim().split('\n');
    assert.ok(urls.includes('https://natyazhnyye-potolki.ru/'));
    return urls.filter((url) => url === sceneUrl).length;
  };
  assert.equal(sceneCount(), 1);
  writeFileSync(join(dest, 'index.html'), html.replace('<head>', '<head><meta name="robots" content="noindex">'));
  assert.equal(sceneCount(), 0);
  writeFileSync(join(dest, 'index.html'), html);
  const critical = html.split('<link rel="stylesheet"')[0];
  assert.match(critical, /\.is-embedded body \{ margin: 0;/);
  assert.match(critical, /\.is-embedded \.c3d__stage \{[^}]*height: 100vh;/);
  assert.doesNotMatch(html, /Прототип|\/prototip\//);
  const script = html.match(/src="(scene\/app\.mjs)\?v=[0-9a-f]{10}"/)?.[1];
  assert.ok(script);
  const app = read(join(dest, script));
  assert.match(app, /index\.php\?route=common\/home#calc/);
  assert.match(app, /index\.php\?route=common\/home#zamer/);
  assert.match(app, /room-worker\.mjs\?v=[0-9a-f]{10}/);
  const worker = read(join(dest, 'scene/room-worker.mjs'));
  assert.match(worker, /room3d\.mjs\?v=[0-9a-f]{10}/);
  // Worker modules cannot use the page's import map.
  for (const file of ['room3d.mjs', ...['geometries/RoundedBoxGeometry', 'objects/Reflector',
    'environments/RoomEnvironment'].map(name => 'vendor/three/examples/jsm/' + name + '.js')]) {
    const source = read(join(dest, 'scene', file));
    assert.doesNotMatch(source, /^(?:import .*|\}) from 'three(?:\/[^']*)?';/m);
    assert.match(source, /from '[.\/a-z]+build\/three\.module\.min\.js'/);
  }
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  for (const dep of Object.values(map)) assert.ok(existsSync(join(dest, dep)), dep);
  assert.ok(existsSync(join(dest, 'calculator/calculator.mjs')));
  const config = JSON.parse(read(join(dest, 'scene/scene-config.json')));
  const validPages = PAGES.map(({ id }) => `../${pageHref(id)}`);
  for (const { storefrontUrl } of config.hotspots) assert.ok(validPages.includes(storefrontUrl), storefrontUrl);
  for (const { id, photo } of config.steps) {
    assert.ok(existsSync(join(dest, 'scene/posters', `${id}.webp`)));
    for (const asset of [photo.src, ...Object.values(photo.textures ?? {})]) {
      assert.ok(existsSync(join(dest, 'scene', asset)));
    }
  }
  assert.match(read(join(dest, '.htaccess')), /^AddType text\/javascript \.mjs$/m);
  assert.equal(existsSync(join(w.home, 'prototip')), false);
  const repeat = run();
  assert.equal(repeat.status, 0, repeat.stderr);
  const [backup] = readdirSync(join(w.home, 'system/storage')).filter((p) => p.startsWith('backup-scene.'));
  assert.equal(read(join(w.home, 'system/storage', backup, 'potolok-v-razreze/index.html')), html);
});

test('deploy staging архивирует макеты и штатные демо-файлы, очищает таблицы своего префикса', (t) => {
  const w = world(t);
  const web = join(w.home, 'site/staging');
  const paths = ['prototip', 'dizajn', 'image/catalog/demo', 'image/cache/catalog/demo'];
  for (const path of paths) {
    mkdirSync(join(web, path), { recursive: true });
    writeFileSync(join(web, path, 'sample.txt'), path);
  }
  mkdirSync(join(web, 'catalog/view/theme'), { recursive: true });
  mkdirSync(join(w.home, 'storage/cache'), { recursive: true });
  writeFileSync(join(web, 'config.php'), "define('DB_PREFIX', 'qa_');\ndefine('DB_DATABASE', 'test_site');\n");
  writeFileSync(join(w.home, 'bin/mysql'), [
    '#!/bin/sh',
    'case "$*" in',
    "  *'LEFT(table_name,'*) printf '%s\\n' qa_article qa_np_lead ;;",
    "  *'SELECT COUNT(*)'*) printf '1\\n' ;;",
    '  *) cat >> "$HOME/sql.log" ;;',
    'esac',
  ].join('\n'), { mode: 0o755 });
  writeFileSync(join(w.home, 'bin/mysqldump'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$HOME/dump.log"\n', { mode: 0o755 });
  const run = (vars = {}) => w.command('site/staging/deploy.sh', {
    WEB_DIR: 'site/staging', STORAGE_DIR: 'storage', DB_NAME: 'test_site', DB_PREFIX: 'qa_', WITH_SQL: '1', ...vars,
  });
  const bad = run({ DB_PREFIX: 'other_' });
  assert.notEqual(bad.status, 0);
  assert.equal(existsSync(join(w.home, 'sql.log')), false);
  assert.ok(existsSync(join(web, 'prototip')));

  const result = run();
  assert.equal(result.status, 0, result.stderr + result.stdout);
  const [archive] = readdirSync(join(w.home, '.staging-archive'));
  for (const path of paths) {
    assert.equal(existsSync(join(web, path)), false, path);
    assert.equal(read(join(w.home, '.staging-archive', archive, path, 'sample.txt')), path);
  }
  assert.ok(existsSync(join(web, 'potolok-v-razreze/index.html')));
  const sql = read(join(w.home, 'sql.log'));
  assert.match(sql, /DELETE FROM `qa_product`/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS `qa_np_lead`/);
  assert.match(sql, /DELETE FROM `qa_np_lead`/);
  assert.doesNotMatch(sql, /`oc_[a-z_]+`/);
  assert.match(read(join(w.home, 'dump.log')), /^qa_article\nqa_np_lead$/m);
  const repeat = run({ WITH_SQL: '0' });
  assert.equal(repeat.status, 0, repeat.stderr + repeat.stdout);
  const replay = read(join(w.home, 'sql.log')).slice(sql.length);
  assert.match(replay, /DELETE FROM `qa_np_lead`/);
  assert.doesNotMatch(replay, /DELETE FROM `qa_product`|CREATE TABLE/);
  assert.equal(readdirSync(join(w.home, 'storage')).filter((p) => p.endsWith('.sql.gz')).length, 1);
});

test('public launch permits crawling and offers calculation and measurement after every article', () => {
  const robots = readFileSync(join(root, 'site/production/robots.txt'), 'utf8');
  assert.match(robots, /^User-agent: \*$/m);
  assert.doesNotMatch(robots, /^Disallow: \/$/m);
  assert.ok(robots.includes('Sitemap: https://natyazhnyye-potolki.ru/sitemap.xml'));
  const templates = join(root, 'site/staging/theme/potolki/template');
  const article = readFileSync(join(templates, 'blog/article.twig'), 'utf8');
  const after = article.split('{{ description }}')[1].split('{% if review_status')[0];
  assert.match(after, /href="index.php\?route=common\/home#calc"/);
  assert.match(after, /np-lead-open[^>]+data-form="zamer"/);
  assert.match(readFileSync(join(templates, 'np/calculator.twig'), 'utf8'), /id="calc"/);
});

test('проверка индексации отклоняет домен из снимка #38 до запроса в сеть', () => {
  const result = spawnSync('php', [
    '-d', 'disable_functions=curl_init', 'experiments/production-seo.php', 'natyazhnye-potolki.ru',
  ], { cwd: root, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /site:natyazhnyye-potolki\.ru/);
});

test('проверка индексации замечает закрытый robots.txt и запреты описания или индексации', () => {
  const check = (input) => spawnSync('php', ['-d', 'disable_functions=curl_init', '-r', `
    require 'experiments/production-seo.php';
    $data = json_decode(stream_get_contents(STDIN), true);
    checkRobots($data['robots'] ?? file_get_contents('site/production/robots.txt'));
    checkHeaders($data['headers'] ?? '', $base);
    $doc = new DOMDocument();
    $doc->loadHTML('<html><head>'.($data['meta'] ?? '').'</head><body>OK</body></html>');
    checkMeta(new DOMXPath($doc), $base);
  `], { cwd: root, input: JSON.stringify(input), encoding: 'utf8' });
  const allowed = check({
    meta: '<meta name="robots" content="index,follow">',
    headers: 'X-Robots-Tag: all\r\nX-Robots-Tag: otherbot: noindex',
  });
  assert.equal(allowed.status, 0, allowed.stdout + allowed.stderr);
  for (const [input, reason] of [
    [{ robots: 'User-agent: *\nDisallow: /\n' }, /Disallow in robots\.txt/],
    [{ robots: 'User-agent: *\nDisallow: /blog/' }, /robots\.txt differs/],
    [{ headers: 'X-Robots-Tag: all\r\nx-robots-tag: googlebot: NoSnippet' }, /nosnippet/i],
    [{ headers: 'X-Robots-Tag: max-snippet:0' }, /max-snippet/i],
    [{ headers: 'X-Robots-Tag: yandex:noindex' }, /noindex/i],
    [{ meta: '<meta name="YANDEX" content="NOINDEX, follow">' }, /noindex/i],
    [{ meta: '<meta name="Googlebot" content="none">' }, /none/i],
    [{ meta: '<meta name="robots" content="max-snippet: 0">' }, /max-snippet/i],
  ]) {
    const denied = check(input);
    assert.notEqual(denied.status, 0, JSON.stringify(input));
    assert.match(denied.stdout + denied.stderr, reason);
  }
});
