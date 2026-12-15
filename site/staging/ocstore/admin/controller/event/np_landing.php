<?php
class ControllerEventNpLanding extends Controller {
	public function menu(&$route, &$data) {
		$extension = 'extension/module/np_landing';
		if ($this->user->hasPermission('access', $extension) && !empty($this->session->data['user_token'])) {
			$data['menus'][] = array('id' => 'menu-np-landing', 'icon' => 'fa-file-text', 'name' => 'SEO-лендинги',
				'href' => $this->url->link($extension, 'user_token=' . $this->session->data['user_token'], true), 'children' => array());
		}
	}
}
