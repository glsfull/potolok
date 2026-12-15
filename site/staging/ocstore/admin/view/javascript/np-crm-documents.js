document.addEventListener('DOMContentLoaded', function () {
  const form = document.querySelector('[data-crm-document-form]');
  if (!form) return;
  const rows = form.querySelector('[data-document-items]');
  const add = form.querySelector('[data-document-add]');
  add.hidden = rows.children.length >= 40;
  add.addEventListener('click', function () {
    const index = rows.children.length;
    if (index >= 40) return;
    const row = rows.lastElementChild.cloneNode(true);
    row.querySelectorAll('input').forEach(function (input) {
      input.name = input.name.replace(/\[\d+\]/, '[' + index + ']');
      input.value = '';
    });
    rows.appendChild(row);
    add.hidden = rows.children.length >= 40;
    row.querySelector('input').focus();
  });
});
