<?php
// Exercise the real feed against the storefront built by stage-4.test.mjs.
define('DIR_APPLICATION', $argv[1] . '/catalog/');
define('DIR_SYSTEM', __DIR__ . '/../site/staging/ocstore/system/');
define('DB_PREFIX', 'oc_');

class Controller {
    public $db, $config, $request, $response;
}

require __DIR__ . '/../site/staging/ocstore/catalog/controller/extension/feed/np_sitemap.php';
$feed = new ControllerExtensionFeedNpSitemap();
$feed->request = (object)['server' => ['REQUEST_URI' => '/sitemap-pages.xml']];
$feed->config = new class {
    public function get($name) {
        return $name === 'config_ssl' ? 'https://natyazhnyye-potolki.ru/' : 0;
    }
};
$feed->db = new class {
    public function query($sql) {
        return (object)['rows' => [], 'num_rows' => 0];
    }
};
$feed->response = new class {
    public function addHeader($header) {}
    public function setOutput($body) {
        $xml = simplexml_load_string($body);
        foreach ($xml->url as $entry) echo $entry->loc, "\n";
    }
};
$feed->index();
