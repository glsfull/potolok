document.addEventListener('DOMContentLoaded', function () {
  var area = document.querySelector('[data-project-upload]');
  if (!area) return;
  var input = area.querySelector('input[type=file]');
  var output = area.querySelector('output');
  function show() {
    output.textContent = input.files.length ? 'Выбрано файлов: ' + input.files.length : '';
  }
  area.addEventListener('dragover', function (event) {
    if (!input.disabled) event.preventDefault();
  });
  area.addEventListener('drop', function (event) {
    if (input.disabled || !event.dataTransfer.files.length) return;
    event.preventDefault();
    input.files = event.dataTransfer.files;
    show();
  });
  input.addEventListener('change', show);
});
