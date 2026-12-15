<?php

class ControllerEventNpPortfolio extends Controller {
	public function menu(&$route, &$data) {
		$extension = 'extension/module/np_portfolio';
		if ($this->user->hasPermission('access', $extension) && !empty($this->session->data['user_token'])) {
			$data['menus'][] = array('id' => 'menu-np-portfolio', 'icon' => 'fa-picture-o', 'name' => 'Портфолио',
				'href' => $this->url->link($extension, 'user_token=' . $this->session->data['user_token'], true), 'children' => array());
		}
	}
}
