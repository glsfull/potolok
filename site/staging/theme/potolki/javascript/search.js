for (const form of document.querySelectorAll('[data-np-search]')) {
  const field = form.elements.namedItem('q');
  const list = form.querySelector('.np-search__suggestions');
  let pending;
  let timer;

  function close() {
    clearTimeout(timer);
    pending?.abort();
    list.hidden = true;
    list.replaceChildren();
  }

  field.addEventListener('input', () => {
    close();
    const query = field.value.trim();
    if (!/[\p{L}\p{N}]{3}/u.test(query)) return;

    timer = setTimeout(async () => {
      const request = new AbortController();
      pending = request;
      const target = new URL(form.action);
      target.search = new URLSearchParams({ q: query, suggest: '1' });
      try {
        const response = await fetch(target, { signal: request.signal });
        if (!response.ok) return;
        const results = await response.json();
        if (request.signal.aborted || field.value.trim() !== query) return;
        for (const result of results) {
          const item = document.createElement('li');
          const link = document.createElement('a');
          link.href = result.href;
          link.textContent = result.title;
          item.append(link);
          list.append(item);
        }
        list.hidden = !list.childElementCount;
      } catch {
        // Submitting the form also works without suggestions.
      }
    }, 250);
  });

  form.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault();
      close();
      field.focus();
    }
  });
}
