import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const library = fileURLToPath(new URL('../ocstore/system/library/np/redirectpath.php', import.meta.url));

test('redirect paths normalize legacy sources and recognize same-store destinations', () => {
  const paths = [
    ['/Old//Blog/', '/old/blog', '/Old//Blog/', '/old/blog'],
    ['/OLD.html', '/old.html', '/OLD.html', '/old.html'],
    ['/', '', '/', ''],
    ['/wrong/../path', '', '', ''],
    ['//elsewhere.example/path', '/elsewhere.example/path', '', ''],
    ['https://store.example/staging/old/?utm_source=test', '', 'https://store.example/staging/old/?utm_source=test', '/old'],
    ['https://elsewhere.example/old/', '', 'https://elsewhere.example/old/', ''],
    ['https://operator@store.example/staging/old/', '', '', ''],
  ];
  const result = spawnSync('php', ['-r', String.raw`
    require $argv[1];
    foreach (json_decode(stream_get_contents(STDIN), true) as $path) {
      $target = Np\RedirectPath::target($path);
      $result[] = array(Np\RedirectPath::source($path), $target,
        Np\RedirectPath::destinationSource($target, 'https://store.example/staging/'));
    }
    echo json_encode($result);
  `, library], { input: JSON.stringify(paths.map(([path]) => path)), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.deepEqual(JSON.parse(result.stdout), paths.map(([, ...expected]) => expected));
});
