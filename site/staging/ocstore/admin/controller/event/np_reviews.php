<?php
class ControllerEventNpReviews extends Controller {
	public function menu(&$route, &$data) {
		$extension = 'extension/module/np_reviews';
		if (!$this->user->hasPermission('access', $extension) || empty($this->session->data['user_token'])) {
			return;
		}
		$data['menus'][] = array('id' => 'menu-np-reviews', 'icon' => 'fa-comments', 'name' => 'Отзывы клиентов',
			'href' => $this->url->link($extension, 'user_token=' . $this->session->data['user_token'], true), 'children' => array());
	}
}
