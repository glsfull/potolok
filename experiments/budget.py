# Расчёт трудозатрат и бюджета для раздела 2.9 ТЗ (чтобы суммы в таблицах сходились).
# Запуск: python3 experiments/budget.py  — печатает таблицу 2.9.3 в Markdown.
# Чел.-дни оптимального варианта берутся из матрицы «этап × роль» (budget_stages.py),
# поэтому таблицы 2.9.2 и 2.9.3 не расходятся.
from budget_stages import ROLES, fmt, stage_totals

RESERVE = 0.15  # резерв на риски

# MVP и максимальный вариант — чел.-дни по ролям; оптимальный — сумма по этапам 2.9.2.
MVP = {
    'PM': 18, 'Архитектор / тимлид': 6, 'Бэкенд-разработчик': 50, 'Фронтенд-разработчик': 30,
    'UI/UX-дизайнер': 14, 'Моушн-дизайнер': 0, '3D-художник': 0, '3D/WebGL-разработчик': 0,
    'SEO-специалист': 14, 'Копирайтер / редактор': 22, 'Автоматизатор (n8n)': 5, 'QA-инженер': 10,
    'DevOps': 4,
}
MAX = {
    'PM': 70, 'Архитектор / тимлид': 36, 'Бэкенд-разработчик': 190, 'Фронтенд-разработчик': 120,
    'UI/UX-дизайнер': 75, 'Моушн-дизайнер': 30, '3D-художник': 40, '3D/WebGL-разработчик': 45,
    'SEO-специалист': 40, 'Копирайтер / редактор': 70, 'Автоматизатор (n8n)': 16, 'QA-инженер': 50,
    'DevOps': 20,
}
FIXED = {  # разовые расходы, ₽: MVP, оптимальный, максимальный
    'Юрист: политика ПДн, согласие, cookie, соглашение, проверка обозначения': (30000, 60000, 60000),
    'Лицензия шаблона и платные модули ocStore': (12000, 20000, 0),
    'Шрифты, стоковые фото, текстуры и HDRI для 3D (лицензии)': (10000, 30000, 60000),
}



def budget():
    """Возвращает строки таблицы и итоги трёх вариантов."""
    opt = stage_totals()
    rows = []
    work = [0, 0, 0]
    pdays = [0, 0, 0]
    for code, title, rate in ROLES:
        d = (MVP[title], opt[code], MAX[title])
        cells = []
        for i in range(3):
            work[i] += d[i] * rate
            pdays[i] += d[i]
            cells.append((d[i], d[i] * rate))
        rows.append((title, rate, cells))
    total = list(work)
    for v in FIXED.values():
        for i in range(3):
            total[i] += v[i]
    reserve = [round(t * RESERVE / 1000) * 1000 for t in total]
    grand = [total[i] + reserve[i] for i in range(3)]
    return rows, pdays, work, reserve, grand


def main():
    rows, pdays, work, reserve, grand = budget()
    print('| Роль | Ставка, ₽/чел.-день | MVP, чел.-дн. | MVP, ₽ | Оптимальный, чел.-дн. | Оптимальный, ₽ | Максимальный, чел.-дн. | Максимальный, ₽ |')
    print('|---|---|---|---|---|---|---|---|')
    for title, rate, cells in rows:
        print(f'| {title} | {fmt(rate)} | ' + ' | '.join(f'{d} | {fmt(s)}' for d, s in cells) + ' |')
    print(f'| **Итого работы** | — | **{pdays[0]}** | **{fmt(work[0])}** | **{pdays[1]}** | **{fmt(work[1])}** | **{pdays[2]}** | **{fmt(work[2])}** |')
    for name, v in FIXED.items():
        print(f'| {name} | — | — | {fmt(v[0])} | — | {fmt(v[1])} | — | {fmt(v[2])} |')
    print(f'| Резерв на риски, {round(RESERVE * 100)}% | — | — | {fmt(reserve[0])} | — | {fmt(reserve[1])} | — | {fmt(reserve[2])} |')
    print(f'| **Итого с резервом** | — | — | **{fmt(grand[0])}** | — | **{fmt(grand[1])}** | — | **{fmt(grand[2])}** |')


if __name__ == '__main__':
    main()
