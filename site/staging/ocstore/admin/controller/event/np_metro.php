<?php
class ControllerEventNpMetro extends Controller {
	public function menu(&$route, &$data) {
		$extension = 'extension/module/np_metro';
		if (!$this->user->hasPermission('access', $extension) || empty($this->session->data['user_token'])) {
			return;
		}
		$data['menus'][] = array('id' => 'menu-np-metro', 'icon' => 'fa-train', 'name' => 'Станции метро',
			'href' => $this->url->link($extension, 'user_token=' . $this->session->data['user_token'], true), 'children' => array());
	}
}
