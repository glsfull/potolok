<?php
class ControllerEventNpCrm extends Controller {
	public function menu(&$route, &$data) {
		$extension = 'extension/module/np_crm';
		if (!$this->user->hasPermission('access', $extension) || empty($this->session->data['user_token'])) {
			return;
		}
		$this->load->model($extension);
		if ($this->model_extension_module_np_crm->role() === '') {
			return;
		}
		$data['menus'][] = array('id' => 'menu-np-crm', 'icon' => 'fa-address-book-o', 'name' => 'CRM',
			'href' => $this->url->link($extension, 'user_token=' . $this->session->data['user_token'], true), 'children' => array());
	}
}
