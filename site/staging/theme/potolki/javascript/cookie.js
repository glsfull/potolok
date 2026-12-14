const config = document.querySelector('[data-np-cookie-config]');
const banner = document.querySelector('[data-np-cookie-banner]');
const dialog = document.querySelector('[data-np-cookie-dialog]');
const form = document.querySelector('[data-np-cookie-form]');
const controls = Array.from(document.querySelectorAll('[data-np-cookie-choice], [data-np-cookie-form] button[type="submit"]'));

if (config.dataset.selected === '0') {
  banner.hidden = false;
  banner.focus({ preventScroll: true });
}

const analytics = form.elements.analytics.checked;
const marketing = form.elements.marketing.checked;
for (const button of document.querySelectorAll('[data-np-cookie-settings]')) {
  button.hidden = false;
  button.addEventListener('click', () => {
    form.elements.analytics.checked = analytics;
    form.elements.marketing.checked = marketing;
    dialog.showModal();
  });
}
dialog.querySelector('[data-np-cookie-close]').addEventListener('click', () => dialog.close());

async function save(choice) {
  controls.forEach(button => { button.disabled = true; });
  const body = new FormData(form);
  body.set('choice', choice);
  try {
    const response = await fetch(form.action, { method: 'POST', body, credentials: 'same-origin' });
    if (response.status === 409) {
      location.reload();
      return;
    }
    if (!response.ok || !(await response.json()).ok) throw new Error('Unable to save cookie choice');
    if (dialog.open) dialog.close();
    banner.hidden = true;
    location.reload();
  } catch {
    const active = dialog.open ? dialog : banner;
    let message = active.querySelector('[role="alert"]');
    if (!message) {
      message = document.createElement('p');
      message.setAttribute('role', 'alert');
      active.append(message);
    }
    message.textContent = 'Не удалось сохранить выбор. Попробуйте ещё раз.';
    controls.forEach(button => { button.disabled = false; });
  }
}

for (const button of banner.querySelectorAll('[data-np-cookie-choice]')) {
  button.addEventListener('click', () => save(button.dataset.npCookieChoice));
}
form.addEventListener('submit', event => {
  event.preventDefault();
  save('custom');
});

function addScript(url) {
  const script = document.createElement('script');
  script.src = url;
  script.async = true;
  document.head.append(script);
}

const counter = Number(config.dataset.metrika);
const scriptUrls = Array.from(config.content.querySelectorAll('[data-src]'), node => node.dataset.src);
if (counter) {
  window.np_ym_id = counter;
  window.ym = window.ym || function (...args) { (window.ym.a ||= []).push(args); };
  window.ym.l = Date.now();
  window.ym(counter, 'init', { clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: true });
  window.ym(counter, 'getClientID', value => {
    const clientId = String(value ?? '');
    if (!/^[0-9]{1,32}$/.test(clientId)) return;
    for (const leadForm of document.querySelectorAll('form[data-np-lead]')) {
      let field = leadForm.elements.namedItem('ym_client_id');
      if (!field) {
        field = document.createElement('input');
        field.type = 'hidden';
        field.name = 'ym_client_id';
        leadForm.append(field);
      }
      field.value = clientId;
    }
  });
  scriptUrls.unshift('https://mc.yandex.ru/metrika/tag.js');
  window.addEventListener('message', event => {
    if (event.origin !== location.origin) return;
    const frame = document.querySelector('[data-np-scene-frame] iframe');
    const { goal, params } = event.data || {};
    if (event.source === frame?.contentWindow && ['ceiling3d_engaged', 'ceiling3d_hotspot', 'ceiling3d_fallback'].includes(goal)) {
      window.ym(counter, 'reachGoal', goal, params);
    }
  });
}
if (scriptUrls.length) {
  const load = () => [...new Set(scriptUrls)].forEach(addScript);
  if ('requestIdleCallback' in window) window.requestIdleCallback(load, { timeout: 5000 });
  else window.setTimeout(load, 1500);
}
