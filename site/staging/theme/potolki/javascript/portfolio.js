document.addEventListener('DOMContentLoaded', () => {
  const catalogSelector = '[data-project-catalog]';
  if (document.querySelector(catalogSelector)) {
    let active;
    async function update(url, append, push) {
      active?.abort();
      const request = new AbortController();
      active = request;
      const current = document.querySelector(catalogSelector);
      current.setAttribute('aria-busy', 'true');
      try {
        const response = await fetch(url, { signal: request.signal });
        if (!response.ok) throw new Error('Portfolio page could not be loaded');
        const html = new DOMParser().parseFromString(await response.text(), 'text/html');
        const next = html.querySelector(catalogSelector);
        if (!next) throw new Error('Portfolio catalog is missing');
        if (append) {
          const cards = next.querySelector('[data-project-grid]');
          current.querySelector('[data-project-grid]').append(...cards.children);
          current.querySelector('[data-project-pages]').replaceWith(next.querySelector('[data-project-pages]'));
          current.querySelector('[data-project-status]').textContent = 'Загружены следующие проекты.';
          current.querySelector('[data-project-more], [data-project-replace]')?.focus();
        } else {
          const open = [...current.querySelectorAll('details')].map(node => node.open);
          [...next.querySelectorAll('details')].forEach((node, index) => { node.open = Boolean(open[index]); });
          current.replaceWith(next);
          next.querySelector('[data-project-status]').textContent = 'Список проектов обновлён.';
          if (push) next.querySelector('button[type=submit]')?.focus();
        }
        const canonical = html.querySelector('link[rel=canonical]');
        if (canonical) document.querySelector('link[rel=canonical]').href = canonical.href;
        document.title = html.title;
        if (push) history.pushState(null, '', response.url);
      } catch (error) {
        if (error.name !== 'AbortError') location.assign(url);
      } finally {
        if (active === request) current.removeAttribute('aria-busy');
      }
    }
    document.addEventListener('submit', event => {
      if (!event.target.matches('[data-project-filter]')) return;
      event.preventDefault();
      const url = new URL(event.target.action);
      url.search = new URLSearchParams(new FormData(event.target));
      update(url.href, false, true);
    });
    document.addEventListener('click', event => {
      const link = event.target.closest(`${catalogSelector} [data-project-more], ${catalogSelector} [data-project-replace]`);
      if (!link || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      update(link.href, link.hasAttribute('data-project-more'), true);
    });
    window.addEventListener('popstate', () => update(location.href, false, false));
  }

  const gallery = document.querySelector('[data-project-gallery]');
  const dialog = document.querySelector('[data-project-lightbox]');
  if (!gallery || !dialog?.showModal) return;
  const links = [...gallery.querySelectorAll('a')];
  const image = dialog.querySelector('img');
  const caption = dialog.querySelector('figcaption');
  let opener;
  let index = 0;
  function show(next) {
    index = (next + links.length) % links.length;
    const link = links[index];
    image.alt = link.querySelector('img').alt;
    image.src = link.href;
    caption.textContent = link.parentElement.querySelector('figcaption')?.textContent ?? '';
  }
  gallery.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    opener = link;
    show(links.indexOf(link));
    dialog.showModal();
  });
  dialog.querySelector('[data-project-photo-prev]')?.addEventListener('click', () => show(index - 1));
  dialog.querySelector('[data-project-photo-next]')?.addEventListener('click', () => show(index + 1));
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowLeft') show(index - 1);
    if (event.key === 'ArrowRight') show(index + 1);
  });
  dialog.addEventListener('close', () => opener?.focus());
});
