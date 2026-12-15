function goal(name) {
  if (typeof window.ym === 'function' && window.np_ym_id) {
    window.ym(window.np_ym_id, 'reachGoal', name);
  }
}

const menu = document.querySelector('.np-home-actions__contact');
document.addEventListener('click', event => {
  if (menu && !menu.contains(event.target)) menu.open = false;
  const link = event.target.closest('a[href]');
  if (!link) return;
  const targets = {
    'https://t.me/': 'click_tg',
    'https://wa.me/': 'click_wa',
    'https://max.ru/': 'click_max',
    'tel:': 'click_phone',
  };
  const target = Object.keys(targets).find(prefix => link.href.startsWith(prefix));
  if (target) goal(targets[target]);
});

menu?.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !menu.open) return;
  menu.open = false;
  menu.querySelector('summary').focus();
});

const chat = document.querySelector('[data-np-chat]');
if (chat) {
  const status = document.querySelector('[data-np-chat-status]');
  const widget = chat.dataset.widget;
  let loading;
  let idleTimer;
  const activity = new AbortController();

  function loadChat() {
    clearTimeout(idleTimer);
    activity.abort();
    if (typeof window.jivo_api?.open === 'function') return Promise.resolve(window.jivo_api);
    loading ||= new Promise((resolve, reject) => {
      const previous = window.jivo_onLoadCallback;
      const script = document.createElement('script');
      const timer = setTimeout(fail, 15000);
      function fail() {
        clearTimeout(timer);
        window.jivo_onLoadCallback = previous;
        script.remove();
        reject(new Error('Chat unavailable'));
      }
      window.jivo_onLoadCallback = () => {
        if (typeof previous === 'function') previous();
        clearTimeout(timer);
        window.jivo_onLoadCallback = previous;
        if (typeof window.jivo_api?.open === 'function') resolve(window.jivo_api);
        else fail();
      };
      script.async = true;
      script.src = `https://code.jivosite.com/widget/${widget}`;
      script.addEventListener('error', fail, { once: true });
      document.head.append(script);
    }).catch(error => {
      loading = undefined;
      throw error;
    });
    return loading;
  }

  chat.addEventListener('click', async () => {
    if (!widget) {
      document.querySelector('footer [data-np-cookie-settings]')?.click();
      status.textContent = 'Для онлайн-чата нужны функциональные cookie.';
      status.hidden = false;
      return;
    }
    chat.disabled = true;
    status.hidden = true;
    try {
      const api = await loadChat();
      api.open();
      goal('chat_open');
      menu.open = false;
    } catch {
      status.textContent = 'Чат временно недоступен. Выберите другой способ связи.';
      status.hidden = false;
    } finally {
      chat.disabled = false;
    }
  });

  if (widget) {
    const resetIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => loadChat().catch(() => {}), 15000);
    };
    for (const event of ['pointerdown', 'keydown', 'scroll']) {
      window.addEventListener(event, resetIdleTimer, { passive: true, signal: activity.signal });
    }
    resetIdleTimer();
  }
}
