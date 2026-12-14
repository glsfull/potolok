<?php

class ControllerInformationNpMetro extends Controller {
	private const ROUTE = 'information/np_metro';
	private const PATH = 'metro/';

	public function route(&$route) {
		if (in_array($this->request->server['REQUEST_METHOD'] ?? '', array('GET', 'HEAD'), true)
			&& strcasecmp(trim($this->path(), '/'), 'metro') === 0) {
			$this->request->get['route'] = $route = self::ROUTE;
		}
	}

	public function index() {
		$canonical = $this->base() . self::PATH;
		if ($this->path() !== self::PATH) {
			parse_str(parse_url(html_entity_decode($this->request->server['REQUEST_URI'] ?? '', ENT_QUOTES, 'UTF-8'), PHP_URL_QUERY) ?? '', $parameters);
			unset($parameters['route'], $parameters['_route_']);
			$query = http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
			return $this->response->redirect($canonical . ($query !== '' ? '?' . $query : ''), 301);
		}

		$stationId = $this->stationId();
		$lines = array();
		$selected = null;
		$prefix = DB_PREFIX;
		$rows = $this->db->query("SELECT station_id, `system`, line_no, line_name, line_color, name, travel_min, visit_days, region_id
			FROM `{$prefix}np_metro_station` WHERE active = 1
			ORDER BY FIELD(`system`, 'metro', 'mck', 'mcd'), CAST(line_no AS UNSIGNED), line_no, sort, station_id")->rows;
		foreach ($rows as $row) {
			$key = strtolower(strtr($row['line_no'], array('А' => 'a', 'а' => 'a')));
			if (!isset($lines[$row['system']][$key])) {
				$lines[$row['system']][$key] = array(
					'name' => $row['line_name'], 'number' => $row['line_no'],
					'color' => preg_match('/^#[a-f0-9]{6}$/iD', $row['line_color']) ? $row['line_color'] : '#555555',
					'stations' => array()
				);
			}
			$lines[$row['system']][$key]['stations'][] = $row;
			if ((int)$row['station_id'] === $stationId) {
				$selected = $row;
			}
		}

		$title = 'Натяжные потолки у метро Москвы';
		$this->document->setTitle($title . ' — бесплатный замер');
		$this->document->setDescription('Выезжаем на бесплатный замер к станциям метро, МЦК и МЦД. Выберите станцию и узнайте примерное время выезда из Люблино.');
		$this->document->addLink($canonical, 'canonical');
		$faq = array(
			'Сколько стоит выезд замерщика?' => 'Замер бесплатный. Специалист привезёт образцы полотен и рассчитает стоимость потолка с монтажом.',
			'Можно вызвать замерщика сегодня?' => 'Укажите удобное время в комментарии. Менеджер проверит расписание и предложит ближайшее свободное время.',
			'Можно договориться о замере в выходные?' => 'Оставьте заявку с желаемым днём. Менеджер уточнит доступность бригады и согласует время.'
		);
		$questions = array();
		foreach ($faq as $question => $answer) {
			$questions[] = array('@type' => 'Question', 'name' => $question,
				'acceptedAnswer' => array('@type' => 'Answer', 'text' => $answer));
		}
		$structured = array('@context' => 'https://schema.org', '@graph' => array(
			array('@type' => 'BreadcrumbList', 'itemListElement' => array(
				array('@type' => 'ListItem', 'position' => 1, 'name' => 'Главная', 'item' => $this->base()),
				array('@type' => 'ListItem', 'position' => 2, 'name' => 'Метро', 'item' => $canonical)
			)),
			array('@type' => 'FAQPage', 'mainEntity' => $questions)
		));
		$this->response->setOutput($this->load->view('information/np_metro', array(
			'header' => $this->load->controller('common/header'), 'footer' => $this->load->controller('common/footer'),
			'base' => $this->base(), 'title' => $title, 'canonical' => $canonical,
			'modes' => array('metro' => 'Метро', 'mck' => 'МЦК', 'mcd' => 'МЦД'), 'lines' => $lines, 'selected' => $selected,
			'projects' => $this->nearby((int)($selected['region_id'] ?? 0)),
			'faq' => $faq, 'structured' => json_encode($structured, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG)
		)));
	}

	public function projects() {
		$prefix = DB_PREFIX;
		$station = $this->stationId();
		$region = $station ? $this->db->query("SELECT region_id FROM `{$prefix}np_metro_station`
			WHERE station_id = $station AND active = 1")->row : array();
		$projects = $this->nearby((int)($region['region_id'] ?? 0));
		$html = $projects ? $this->load->view('np/project_cards', array('projects' => $projects)) : '';
		$this->response->addHeader('Content-Type: application/json; charset=utf-8');
		$this->response->setOutput(json_encode(array('html' => $html), JSON_UNESCAPED_UNICODE));
	}

	private function nearby(int $region): array {
		if (!$region) {
			return array();
		}
		require_once DIR_SYSTEM . 'library/np/portfolio.php';
		$this->load->model('catalog/np_portfolio');
		$model = $this->model_catalog_np_portfolio;
		return $model->withLinks($model->nearStation($region));
	}

	private function stationId(): int {
		$station = $this->request->get['station'] ?? '';
		return is_string($station) && ctype_digit($station) ? (int)$station : 0;
	}

	private function path() {
		$path = explode('?', $this->request->server['REQUEST_URI'] ?? '', 2)[0];
		$root = parse_url($this->base(), PHP_URL_PATH) ?: '/';
		return strpos($path, $root) === 0 ? substr($path, strlen($root)) : '';
	}

	private function base() {
		return rtrim($this->config->get('config_ssl') ?: $this->config->get('config_url'), '/') . '/';
	}
}
