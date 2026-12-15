<?php
class ControllerEventNpPromo extends Controller {
	public function menu(&$route, &$data) {
		$extension = 'extension/module/np_promo';
		if ($this->user->hasPermission('access', $extension) && !empty($this->session->data['user_token'])) {
			$data['menus'][] = array('id' => 'menu-np-promo', 'icon' => 'fa-tag', 'name' => 'Акции',
				'href' => $this->url->link($extension, 'user_token=' . $this->session->data['user_token'], true), 'children' => array());
		}
	}
}
