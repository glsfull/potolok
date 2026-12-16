import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const deploy = fileURLToPath(new URL('../deploy.sh', import.meta.url));

test('выкладка включает тему и отдаёт её файлы при закрытой маске прав SSH', (context) => {
  const root = mkdtempSync(join(tmpdir(), 'potolok-stage-deploy-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, 'bin');
  const site = join(root, 'public_html', 'staging');
  const storage = join(root, 'storage');
  for (const dir of [bin, join(site, 'catalog', 'view', 'theme'), join(storage, 'cache')]) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(join(site, 'config.php'), "define('DB_PREFIX', 'qa_');\ndefine('DB_DATABASE', 'test');\n");
  writeFileSync(join(site, '.htaccess'), 'AuthType Basic\n');
  for (const marker of ['stock-cleaned', 'blog-innodb', 'approved-pages']) {
    writeFileSync(join(storage, '.stage-4-' + marker), '');
  }
  writeFileSync(join(bin, 'ssh'), `#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$NP_DEPLOY_FIXTURE"
if [[ "$1" == *"cat > .staging-deploy.tgz" ]]; then
  cat > .staging-deploy.tgz
else
  sed 's@^cd ~$@cd "$NP_DEPLOY_FIXTURE"@' | bash -s
fi
`, { mode: 0o755 });
  writeFileSync(join(bin, 'mysql'), `#!/usr/bin/env bash
set -euo pipefail
if [[ "$*" == *"SELECT COUNT(*)"* ]]; then
  echo 1
else
  cat >> "$NP_DEPLOY_FIXTURE/applied.sql"
fi
`, { mode: 0o755 });
  writeFileSync(join(bin, 'php7.4'), `#!/usr/bin/env bash
if [ "$1" != -l ]; then printf '%s\\n' "$@" > "$NP_DEPLOY_FIXTURE/worker-args"; fi
`, { mode: 0o755 });

  const run = () => spawnSync(deploy, [], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: bin + ':' + process.env.PATH,
      SSH_CMD: join(bin, 'ssh'),
      NP_DEPLOY_FIXTURE: root,
      DB_NAME: 'test',
      DB_PREFIX: 'qa_',
      WEB_DIR: 'public_html/staging',
      STORAGE_DIR: 'storage',
      WITH_SQL: '1',
      ENABLE_LEAD_QUEUE: '1',
      QUEUE_SCHEDULER: 'external',
    },
  });
  const result = run();
  assert.equal(result.status, 0, result.stderr || result.stdout);
  for (const path of ['catalog/view/theme/potolki/template/common/home.twig', 'potolok-v-razreze/index.html', 'potolok-v-razreze/scene/app.mjs']) {
    assert.equal(statSync(join(site, path)).mode & 0o777, 0o644, path);
  }
  for (const path of ['catalog/view/theme/potolki', 'potolok-v-razreze', 'potolok-v-razreze/scene']) {
    assert.equal(statSync(join(site, path)).mode & 0o777, 0o755, path);
  }
  assert.equal(statSync(join(storage, 'np-lead-worker.php')).mode & 0o777, 0o600);
  const access = readFileSync(join(site, '.htaccess'), 'utf8');
  assert.match(access, /^AuthType Basic$/m);
  assert.match(access, /Header always set Cache-Control "private, no-store".*np_crm/);
  const scene = readFileSync(join(site, 'potolok-v-razreze/index.html'), 'utf8');
  assert.match(scene, /<link rel="canonical" href="\.\/"/);
  assert.doesNotMatch(scene, /https:\/\/natyazhnyye-potolki\.ru\/potolok-v-razreze\//);
  assert.doesNotMatch(scene, /<meta name="robots" content="noindex/);
  assert.equal((scene.match(/<section><h2>/g) ?? []).length, 5);
  const sql = readFileSync(join(root, 'applied.sql'), 'utf8');
  assert.match(sql, /SET value = 'potolki' WHERE store_id = 0 AND `key` = 'theme_default_directory'/);
  assert.match(sql, /SET value = '1' WHERE store_id = 0 AND `key` = 'np_lead_queue_status'/);
  assert.match(sql, /ALTER TABLE `qa_article_description` ADD FULLTEXT KEY np_search_text/);
  assert.match(sql, /table_name = REPLACE\('`qa_information_description`', '`', ''\)/);
  assert.match(sql, /np_sitemap_index.*catalog\/controller\/extension\/feed\/google_sitemap\/before/);
  assert.match(sql, /np_sitemap_html.*catalog\/controller\/information\/sitemap\/before/);
  assert.match(sql, /np_redirect_missing.*catalog\/controller\/error\/not_found\/before/);
  assert.match(sql, /np_metro_route.*catalog\/controller\/error\/not_found\/before/);
  assert.equal((sql.match(/INSERT INTO `qa_np_keyword_cluster`/g) ?? []).length, 57);
  assert.equal((sql.match(/^\(@cluster_id, CONVERT/gm) ?? []).length, 1756);
  const stations = sql.split('INSERT INTO `qa_np_metro_station`')[1].split('ON DUPLICATE KEY UPDATE')[0];
  assert.equal((stations.match(/^\(CONVERT\(/gm) ?? []).length, 450);
  assert.deepEqual(readFileSync(join(root, 'worker-args'), 'utf8').trim().split('\n'), [join(storage, 'np-lead-worker.php'), site]);
  assert.match(result.stdout, /Планировщик хостинга.*np-lead-worker\.php/);

  const existingScene = join(site, 'potolok-v-razreze', 'deployed');
  const existingTheme = join(site, 'catalog', 'view', 'theme', 'potolki', 'deployed');
  writeFileSync(existingScene, 'previous scene');
  writeFileSync(existingTheme, 'previous theme');
  writeFileSync(join(bin, 'cp'), `#!/usr/bin/env bash
if [[ "$*" == *"/.scene-next."* ]]; then exit 19; fi
exec /bin/cp "$@"
`, { mode: 0o755 });
  assert.equal(run().status, 19);
  assert.equal(readFileSync(join(site, '.htaccess'), 'utf8'), access);
  assert.equal(readFileSync(existingScene, 'utf8'), 'previous scene');
  assert.equal(readFileSync(existingTheme, 'utf8'), 'previous theme');
});
