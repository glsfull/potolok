import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const library = fileURLToPath(new URL('../ocstore/system/library/np/', import.meta.url));

function php(script, args = [], input = null) {
  return JSON.parse(execFileSync('php', ['-r', script, library, ...args], { input, encoding: 'utf8' }));
}

test('portfolio filters accept several known values and discard unknown input', () => {
  const filters = php(String.raw`
    require $argv[1] . 'portfolio.php';
    $input = json_decode(stream_get_contents(STDIN), true);
    $types = array('type' => array(array('slug' => 'matovye'), array('slug' => 'paryashchie')));
    echo json_encode(Np\Portfolio::filter($input, $types + Np\Portfolio::RANGES));
  `, [], JSON.stringify({ type: 'paryashchie,unavailable,matovye', area: ['15-30', { wrong: 'value' }, '15-30'], budget: 'unavailable' }));
  assert.deepEqual(filters, { type: ['matovye', 'paryashchie'], area: ['15-30'] });
});

test('the project calculator accepts only parameters supported by the storefront', () => {
  const result = php(String.raw`
    require $argv[1] . 'portfolio.php';
    $input = json_decode(stream_get_contents(STDIN), true);
    echo json_encode(Np\Portfolio::preset($input));
  `, [], JSON.stringify({ area: '36.5', perimeter: 400.1, wall: 'porcelain', canvas: 'coldStretch', profile: 'no-such-profile',
    corners: 41, spotLight: 0, heightOver3m: true, region: 2, price_total: 1 }));
  assert.deepEqual(result, { area: 36.5, wall: 'porcelain', canvas: 'coldStretch', spotLight: 0, heightOver3m: '1' });
});

test('project photographs generate two private WebP sizes and discard JPEG metadata', (t) => {
  const world = mkdtempSync(join(tmpdir(), 'portfolio-images-'));
  t.after(() => rmSync(world, { recursive: true, force: true }));
  const variants = php(String.raw`
    require $argv[1] . 'photo.php';
    mkdir($argv[2] . '/web/admin', 0700, true);
    mkdir($argv[2] . '/private', 0700);
    define('DIR_APPLICATION', $argv[2] . '/web/admin/');
    define('DIR_STORAGE', $argv[2] . '/private/');
    $source = $argv[2] . '/source.jpg';
    $image = imagecreatetruecolor(800, 400);
    imagejpeg($image, $source);
    $marker = "Exif\0\0Synthetic metadata";
    $original = file_get_contents($source);
    file_put_contents($source, substr($original, 0, 2) . "\xFF\xE1" . pack('n', strlen($marker) + 2) . $marker . substr($original, 2));
    $paths = array(DIR_STORAGE . 'project/full.webp' => 640, DIR_STORAGE . 'project/thumb.webp' => 320);
    Np\Photo::webp($source, $paths);
    $result = array();
    foreach (array_keys($paths) as $path) {
      $info = getimagesize($path);
      $result[] = array($info[0], $info[1], $info['mime'], strpos(file_get_contents($path), $marker) === false, fileperms($path) & 0777);
    }
    echo json_encode($result);
  `, [world]);
  assert.deepEqual(variants, [[640, 320, 'image/webp', true, 0o600], [320, 160, 'image/webp', true, 0o600]]);
});
