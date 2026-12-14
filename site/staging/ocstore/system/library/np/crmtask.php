<?php
namespace Np;

final class CrmTask {
	public const TYPES = array('call' => 'Звонок', 'measure' => 'Замер', 'install' => 'Монтаж', 'payment' => 'Оплата');
	public const STATUSES = array('open' => 'Открыта', 'done' => 'Выполнено', 'canceled' => 'Отменено');
	public const MANUAL = array('call' => 'Звонок', 'payment' => 'Оплата');
}
