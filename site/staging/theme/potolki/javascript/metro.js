(() => {
  const search = document.querySelector('[data-metro-search]');
  if (!search) return;

  const input = search.querySelector('input');
  const suggestions = search.querySelector('datalist');
  const selection = document.querySelector('[data-metro-selection]');
  const form = document.querySelector('#metro-zamer');
  const stationField = form.querySelector('[name="metro_station_id"]');
  const travel = selection.querySelector('[data-metro-travel]');
  const days = selection.querySelector('[data-metro-days]');
  const empty = document.querySelector('[data-metro-empty]');
  const byLabel = new Map();
  const options = document.createDocumentFragment();
  const projects = document.querySelector('[data-metro-projects]');
  const projectList = projects.querySelector('[data-metro-projects-list]');
  let projectRequest;

  async function showProjects(station) {
    projectRequest?.abort();
    projects.hidden = true;
    projectList.replaceChildren();
    if (!station.projectRegion) return;
    const request = new AbortController();
    projectRequest = request;
    const url = new URL('index.php', document.baseURI);
    url.search = new URLSearchParams({ route: 'information/np_metro/projects', station: station.id });
    try {
      const response = await fetch(url, { signal: request.signal });
      if (!response.ok) return;
      const { html } = await response.json();
      if (!request.signal.aborted && html) {
        projectList.innerHTML = html;
        projects.hidden = false;
      }
    } catch (error) {
      if (error.name !== 'AbortError') projects.hidden = true;
    }
  }

  function choose(station) {
    const changed = stationField.value !== station.id;
    stationField.value = station.id;
    input.value = station.label;
    selection.querySelector('[data-metro-name]').textContent = station.name;
    selection.querySelector('[data-metro-line]').textContent = station.line;
    const request = selection.querySelector('a');
    request.textContent = `Вызвать замерщика к станции «${station.name}»`;
    request.href = station.href;
    travel.querySelector('strong').textContent = station.minutes;
    travel.hidden = !station.minutes;
    days.querySelector('strong').textContent = station.days;
    days.hidden = !station.days;
    form.hidden = selection.hidden = false;
    empty.hidden = true;
    if (changed) showProjects(station);
    if (changed && window.ym && window.np_ym_id) window.ym(window.np_ym_id, 'reachGoal', 'metro_search');
  }

  for (const link of document.querySelectorAll('[data-metro-station]')) {
    const name = link.textContent.trim();
    const line = link.closest('section').querySelector('h3 span:last-child').textContent.trim();
    const station = {
      name, line, label: `${name} · ${line}`, id: link.dataset.metroStation,
      minutes: link.dataset.minutes, days: link.dataset.days || '',
      projectRegion: link.hasAttribute('data-metro-project-region'),
      href: link.href.replace(/#metro-search$/, '#metro-zamer'),
    };
    byLabel.set(station.label.toLowerCase(), station);
    options.append(new Option(station.label, station.label));
    if (station.id === stationField.value) input.value = station.label;
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      choose(station);
      input.focus();
    });
  }
  suggestions.append(options);
  search.hidden = false;
  selection.querySelector('a').addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    form.scrollIntoView({ block: 'start' });
    form.querySelector('input[type="tel"]').focus({ preventScroll: true });
  });
  input.addEventListener('input', () => {
    const match = byLabel.get(input.value.trim().toLowerCase());
    if (match) choose(match);
  });
})();
