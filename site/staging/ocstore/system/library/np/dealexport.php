<?php
namespace Np;

final class DealExport {
	private const COLUMNS = array(
		'deal_id' => 'Номер сделки', 'title' => 'Сделка', 'stage_name' => 'Этап',
		'amount' => 'Сумма, ₽', 'paid_amount' => 'Оплачено, ₽', 'source' => 'Источник',
		'responsible_id' => 'Номер ответственного', 'created_at' => 'Создана', 'closed_at' => 'Закрыта'
	);
	private const NUMERIC = array('deal_id', 'amount', 'paid_amount', 'responsible_id');
	private const SHEET_NAMESPACE = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

	private static function rows(array $deals, array $columns, array $numeric): iterable {
		yield array_values($columns);
		foreach ($deals as $deal) {
			$row = array();
			foreach ($columns as $column => $label) {
				$value = $deal[$column] ?? '';
				$row[] = in_array($column, $numeric, true) && is_numeric($value) ? $value + 0 : (string)$value;
			}
			yield $row;
		}
	}

	public static function csv(array $deals, array $columns = self::COLUMNS, array $numeric = self::NUMERIC): string {
		$output = '';
		foreach (self::rows($deals, $columns, $numeric) as $row) {
			$fields = array_map(static function ($value) {
				if (is_string($value) && preg_match('/\A(?:[\t\r\n]|[\p{Z}\s]*[=+@\-＝＋＠－])/u', $value)) {
					$value = "'" . $value;
				}
				return '"' . str_replace('"', '""', (string)$value) . '"';
			}, $row);
			$output .= implode(',', $fields) . "\r\n";
		}
		return $output;
	}

	public static function xlsx(array $deals, array $columns = self::COLUMNS, array $numeric = self::NUMERIC, string $sheetName = 'Сделки'): string {
		$sheet = new \XMLWriter();
		$sheet->openMemory();
		$sheet->startDocument('1.0', 'UTF-8');
		$sheet->startElementNS(null, 'worksheet', self::SHEET_NAMESPACE);
		$sheet->startElement('sheetData');
		foreach (self::rows($deals, $columns, $numeric) as $row) {
			$sheet->startElement('row');
			foreach ($row as $value) {
				$sheet->startElement('c');
				if (is_string($value)) {
					$sheet->writeAttribute('t', 'inlineStr');
					$sheet->startElement('is');
					$sheet->startElement('t');
					$sheet->writeAttribute('xml:space', 'preserve');
					$sheet->text(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/', '', $value));
					$sheet->endElement();
					$sheet->endElement();
				} else {
					$sheet->writeElement('v', (string)$value);
				}
				$sheet->endElement();
			}
			$sheet->endElement();
		}
		$sheet->endDocument();

		$archive = tempnam(sys_get_temp_dir(), 'np-deals-');
		if ($archive === false) {
			throw new \RuntimeException('Cannot create export file');
		}
		try {
			$zip = new \ZipArchive();
			if ($zip->open($archive, \ZipArchive::OVERWRITE) !== true) {
				throw new \RuntimeException('Cannot open export file');
			}
			$relationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
			$package = 'http://schemas.openxmlformats.org/package/2006/relationships';
			$content = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
			$files = array(
				'[Content_Types].xml' => '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
					. '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
					. '<Override PartName="/xl/workbook.xml" ContentType="' . $content . '.sheet.main+xml"/>'
					. '<Override PartName="/xl/worksheets/deals.xml" ContentType="' . $content . '.worksheet+xml"/></Types>',
				'_rels/.rels' => '<Relationships xmlns="' . $package . '">'
					. '<Relationship Id="workbook" Type="' . $relationship . '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
				'xl/workbook.xml' => '<workbook xmlns="' . self::SHEET_NAMESPACE . '" xmlns:r="' . $relationship . '">'
					. '<sheets><sheet name="' . htmlspecialchars($sheetName, ENT_QUOTES | ENT_XML1, 'UTF-8') . '" sheetId="1" r:id="deals"/></sheets></workbook>',
				'xl/_rels/workbook.xml.rels' => '<Relationships xmlns="' . $package . '">'
					. '<Relationship Id="deals" Type="' . $relationship . '/worksheet" Target="worksheets/deals.xml"/></Relationships>',
				'xl/worksheets/deals.xml' => $sheet->outputMemory()
			);
			foreach ($files as $name => $contents) {
				if (!$zip->addFromString($name, $contents)) {
					$zip->close();
					throw new \RuntimeException('Cannot write spreadsheet');
				}
			}
			if (!$zip->close() || ($output = file_get_contents($archive)) === false) {
				throw new \RuntimeException('Cannot read spreadsheet');
			}
			return $output;
		} finally {
			unlink($archive);
		}
	}
}
