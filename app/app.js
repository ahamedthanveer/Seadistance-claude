(function () {
  'use strict';

  const { SeaRouter, voyage, unwrap, KM_PER_NM } = window.SeaRouter;
  const router = new SeaRouter(window.SEA_NETWORK, window.LAND_MASK);
  const $ = (id) => document.getElementById(id);
  const PASSAGES = [
    ['suez', 'Suez Canal'], ['panama', 'Panama Canal'], ['babalmandab', 'Bab el Mandeb'],
    ['ormuz', 'Strait of Hormuz'], ['malacca', 'Malacca Strait'], ['sunda', 'Sunda Strait'],
    ['gibraltar', 'Gibraltar'], ['dardanelles', 'Dardanelles'], ['bosporus', 'Bosporus'],
    ['south_africa', 'Cape of Good Hope'], ['chili', 'Cape Horn / Magellan'], ['bering', 'Bering Strait'],
    ['corinth', 'Corinth Canal'], ['northwest', 'Northwest Passage'], ['don-volga', 'Volga-Don Canal'],
  ];
  const LABEL = Object.fromEntries(PASSAGES);
  const ALIASES = {
    bombay: 'mumbai', mumbai: 'bombay', madras: 'chennai', calcutta: 'kolkata', kolkata: 'calcutta',
    cochin: 'kochi', kochi: 'cochin', tuticorin: 'thoothukudi', thoothukudi: 'tuticorin',
    vizag: 'visakhapatnam', saigon: 'ho chi minh', tsingtao: 'qingdao', pusan: 'busan', busan: 'pusan',
  };
  const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const ports = window.SEA_PORTS.map(([code, name, country, lon, lat, major]) => ({
    code, name, country, lon, lat, major, key: plain(name), all: plain(`${name} ${country} ${code}`),
  }));

  const state = {
    stops: [null, null],
    avoid: new Set(['northwest', 'don-volga', 'corinth']),
    options: [],
    chosen: 0,
  };

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props || {});
    children.forEach((c) => node.append(c));
    return node;
  }

  function search(text) {
    const at = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (at) {
      const lat = Number(at[1]);
      const lon = Number(at[2]);
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
      return [{ code: '', name: `${lat}, ${lon}`, country: 'Position', lon, lat }];
    }
    const q = plain(text.trim());
    if (!q) return [];
    const queries = [q, ALIASES[q]].filter(Boolean);
    const score = (p) => Math.min(...queries.map((x) => {
      if (p.key === x || p.code.toLowerCase() === x) return 0;
      if (p.key.startsWith(x)) return 2;
      if (x.split(/\s+/).every((w) => p.all.includes(w))) return 4;
      return 9;
    })) - (p.major ? 1 : 0);
    return ports.map((p) => [score(p), p]).filter(([s]) => s < 8)
      .sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length).slice(0, 12).map(([, p]) => p);
  }

  function portLabel(p) {
    return p.code && p.name !== p.country ? `${p.name}, ${p.country}` : p.name;
  }

  function drawStops() {
    $('stops').replaceChildren(...state.stops.map((stop, i) => {
      const role = i === 0 ? 'From' : i === state.stops.length - 1 ? 'To' : 'Via';
      const input = el('input', {
        type: 'text', value: stop ? portLabel(stop) : '', autocomplete: 'off', spellcheck: false,
        placeholder: `${role}: port, code or lat, lon`,
      });
      const listId = `list-${i}`;
      input.setAttribute('aria-label', `${role} port ${i + 1}`);
      input.setAttribute('role', 'combobox');
      input.setAttribute('aria-controls', listId);
      input.setAttribute('aria-expanded', 'false');
      const remove = el('button', { type: 'button', textContent: '\u00d7', title: 'Remove' });
      remove.setAttribute('aria-label', `Remove ${role} port`);
      const row = el('div', { className: 'stop' }, input, remove);
      let matches = [];
      let active = 0;
      let list = null;

      const close = () => {
        if (list) list.remove();
        list = null;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
      };
      const pick = (p) => {
        close();
        state.stops[i] = p;
        state.chosen = 0;
        drawStops();
        calculate();
        const next = $('stops').querySelectorAll('input')[state.stops.findIndex((s) => !s)];
        if (next) next.focus();
      };
      const open = () => {
        close();
        if (!input.value.trim()) return;
        matches = search(input.value);
        active = 0;
        list = el('ul', { className: 'list', id: listId });
        list.setAttribute('role', 'listbox');
        if (!matches.length) list.append(el('li', { className: 'none', textContent: 'No port found. Check the spelling or enter lat, lon.' }));
        matches.forEach((p, k) => {
          const li = el('li', { id: `${listId}-${k}` }, el('span', { textContent: portLabel(p) }), el('small', { textContent: p.code }));
          li.setAttribute('role', 'option');
          li.addEventListener('mousedown', (ev) => { ev.preventDefault(); pick(p); });
          list.append(li);
        });
        row.append(list);
        input.setAttribute('aria-expanded', 'true');
        mark();
      };
      const mark = () => [...list.children].forEach((li, k) => {
        if (!matches.length) return;
        li.setAttribute('aria-selected', String(k === active));
        if (k === active) {
          li.scrollIntoView({ block: 'nearest' });
          input.setAttribute('aria-activedescendant', li.id);
        }
      });
      input.addEventListener('focus', () => input.select());
      input.addEventListener('input', open);
      input.addEventListener('blur', () => {
        close();
        if (!input.value.trim() && state.stops[i]) {
          state.stops[i] = null;
          calculate();
        } else if (state.stops[i]) input.value = portLabel(state.stops[i]);
      });
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') close();
        if (!list || !matches.length) return;
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
          ev.preventDefault();
          active = (active + (ev.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length;
          mark();
        }
        if (ev.key === 'Enter') { ev.preventDefault(); pick(matches[active]); }
      });
      remove.addEventListener('click', () => {
        if (state.stops.length > 2) state.stops.splice(i, 1);
        else state.stops[i] = null;
        state.chosen = 0;
        drawStops();
        calculate();
      });
      return row;
    }));
  }

  const number = (nm) => (($('unit').value === 'km' ? nm * KM_PER_NM : nm))
    .toLocaleString('en', { maximumFractionDigits: 0 });
  const unit = () => $('unit').value;
  const settings = () => ({ speed: Number($('speed').value), marginPct: Number($('margin').value) });

  function duration(hours) {
    const whole = Math.round(hours);
    return `${Math.floor(whole / 24)} d ${whole % 24} h`;
  }

  function routeName(r) {
    const main = r.passages.filter((p) => ['suez', 'panama', 'south_africa', 'chili', 'corinth', 'northwest'].includes(p));
    return main.length ? `Via ${main.map((p) => LABEL[p]).join(', ')}` : 'Direct';
  }

  const STORE = 'sea-distance-agreed';
  let agreed = {};
  try {
    agreed = JSON.parse(localStorage.getItem(STORE)) || {};
  } catch {
    agreed = {};
  }

  function saveAgreed() {
    try {
      localStorage.setItem(STORE, JSON.stringify(agreed));
    } catch {
      window.alert('This browser did not save the agreed distance. Use Save to file to keep it.');
    }
    const picked = state.options[state.chosen];
    state.options.sort((a, b) => effective(a) - effective(b));
    state.chosen = Math.max(0, state.options.indexOf(picked));
    render(false);
    drawAgreed();
  }

  function agreedKey(a, b, leg) {
    const ends = [a, b].map((p) => `${p.code}|${p.name}`).sort();
    return [...ends, routeName({ passages: [...leg.passages].sort() })].join('>');
  }

  function addSupplied() {
    const SEEN = 'sea-distance-supplied';
    let seen = [];
    try {
      seen = JSON.parse(localStorage.getItem(SEEN)) || [];
    } catch {
      seen = [];
    }
    const find = ([code, name]) => ports.find((p) => p.code === code && p.name === name);
    (window.SEA_AGREED || []).forEach((e) => {
      const id = [...e.from, ...e.to, ...e.closed, e.nm].join('|');
      const a = find(e.from);
      const b = find(e.to);
      if (seen.includes(id) || !a || !b) return;
      const avoid = ['northwest', 'don-volga', 'corinth', ...e.closed];
      const leg = router.lanes([[a.lon, a.lat], [b.lon, b.lat]], avoid);
      if (!leg) return;
      const key = agreedKey(a, b, leg);
      if (!agreed[key]) agreed[key] = { nm: e.nm, from: portLabel(a), to: portLabel(b), route: routeName(leg), source: e.source };
      seen.push(id);
    });
    try {
      localStorage.setItem(STORE, JSON.stringify(agreed));
      localStorage.setItem(SEEN, JSON.stringify(seen));
    } catch {
      return;
    }
  }

  function legNm(route, i) {
    const stops = state.stops.filter(Boolean);
    const entry = agreed[agreedKey(stops[i], stops[i + 1], route.legs[i])];
    return entry ? entry.nm : route.legs[i].nm;
  }

  function effective(route) {
    return route.legs.reduce((sum, l, i) => sum + legNm(route, i), 0);
  }

  function askAgreed(cell, a, b, leg) {
    const key = agreedKey(a, b, leg);
    const factor = unit() === 'km' ? KM_PER_NM : 1;
    const input = el('input', { type: 'number', min: '1', step: 'any', required: true });
    input.value = agreed[key] ? Number((agreed[key].nm * factor).toFixed(1)) : '';
    input.setAttribute('aria-label', `Agreed distance in ${unit()}, ${a.name} to ${b.name}`);
    const form = el('form', { className: 'agree' }, input,
      el('button', { type: 'submit', className: 'quiet', textContent: 'Save' }));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const value = Number(input.value);
      if (!(value > 0)) return;
      agreed[key] = { nm: value / factor, from: portLabel(a), to: portLabel(b), route: routeName(leg) };
      saveAgreed();
    });
    input.addEventListener('keydown', (ev) => ev.key === 'Escape' && render(false));
    cell.append(form);
    input.focus();
  }

  function drawAgreed() {
    const keys = Object.keys(agreed);
    $('agreed-count').textContent = `(${keys.length})`;
    $('agreed').replaceChildren(...(keys.length ? keys.map((key) => {
      const e = agreed[key];
      const remove = el('button', { type: 'button', className: 'link', textContent: 'Remove' });
      remove.setAttribute('aria-label', `Remove agreed distance ${e.from} to ${e.to}`);
      remove.addEventListener('click', () => { delete agreed[key]; saveAgreed(); });
      return el('p', {}, `${e.from} \u2013 ${e.to}, ${e.route}: ${number(e.nm)} ${unit()}${e.source ? ` (${e.source})` : ''} `, remove);
    }) : [el('p', { className: 'muted', textContent: 'None yet. Choose a route, then press Set agreed beside a leg.' })]));
    $('agreed-save').disabled = !keys.length;
  }

  function saveFile(text, name, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function loadAgreed(file) {
    try {
      const data = JSON.parse(await file.text());
      const good = Object.entries(data).filter(([k, e]) => k.split('>').length === 3 && e && e.nm > 0 &&
        Number.isFinite(e.nm) && [e.from, e.to, e.route].every((x) => typeof x === 'string'));
      if (!good.length) throw new Error('empty');
      good.forEach(([k, e]) => { 
        agreed[k] = { nm: e.nm, from: e.from, to: e.to, route: e.route };
        if (typeof e.source === 'string') agreed[k].source = e.source;
      });
      saveAgreed();
    } catch {
      window.alert('That file has no agreed distances. Choose a file made with Save to file.');
    }
  }

  let pending = 0;
  function calculate() {
    const stops = state.stops.filter(Boolean);
    const turn = ++pending;
    saveLink();
    if (stops.length < 2) {
      state.options = [];
      render(true);
      return;
    }
    $('result').replaceChildren(el('p', { className: 'muted', textContent: 'Calculating\u2026' }));
    setTimeout(() => {
      if (turn !== pending) return;
      state.options = router.options(stops.map((s) => [s.lon, s.lat]), [...state.avoid]);
      state.options.sort((a, b) => effective(a) - effective(b));
      if (state.chosen >= state.options.length) state.chosen = 0;
      render(true);
    }, 30);
  }

  function render(fit) {
    const box = $('result');
    const stops = state.stops.filter(Boolean);
    box.replaceChildren();
    $('closed').textContent = `(${state.avoid.size} closed)`;
    drawMap(fit);
    if (stops.length < 2) {
      box.append(el('p', { className: 'muted', textContent: 'Choose two ports to see the distance.' }));
      return;
    }
    if (!state.options.length) {
      box.append(el('p', { className: 'warn', textContent: 'No sea route with these passages closed. Open one above and the route will recalculate.' }));
      return;
    }
    const r = state.options[state.chosen];
    const v = voyage(effective(r), settings());
    box.append(el('div', { className: 'total', textContent: `${number(v.nm)} ${unit()}` }));
    let times = v.hours === null ? 'Enter a speed to see the sailing time.' : `${duration(v.hours)} at ${$('speed').value} knots`;
    const depart = $('depart').value ? new Date($('depart').value) : null;
    if (v.hours !== null && depart) {
      times += `, arriving ${new Date(depart.getTime() + v.hours * 3600e3).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`;
    }
    box.append(el('p', { className: 'times muted', textContent: times }));

    if (state.options.length > 1) {
      state.options.forEach((o, i) => {
        const nm = voyage(effective(o), settings()).nm;
        const extra = i ? `+${number(nm - voyage(effective(state.options[0]), settings()).nm)}` : 'Shortest';
        const b = el('button', { type: 'button', className: 'option' },
          el('span', { textContent: routeName(o) }), el('b', { textContent: `${number(nm)} ${unit()}` }),
          el('span', { className: 'muted', textContent: extra }));
        b.setAttribute('aria-pressed', String(i === state.chosen));
        b.addEventListener('click', () => { state.chosen = i; render(true); });
        box.append(b);
      });
    }

    const body = el('tbody');
    r.legs.forEach((l, i) => {
      const lv = voyage(legNm(r, i), settings());
      const entry = agreed[agreedKey(stops[i], stops[i + 1], l)];
      const isAgreed = Boolean(entry);
      const cell = el('td', {}, `${stops[i].name} to ${stops[i + 1].name}`);
      if (isAgreed) {
        cell.append(el('div', { className: 'tag', textContent: `Agreed${entry.source ? ` (${entry.source})` : ''}. Calculated: ${number(voyage(l.nm, settings()).nm)} ${unit()}` }));
      }
      const set = el('button', { type: 'button', className: 'link', textContent: isAgreed ? 'Change agreed' : 'Set agreed' });
      set.setAttribute('aria-label', `${set.textContent} distance, ${stops[i].name} to ${stops[i + 1].name}`);
      set.addEventListener('click', () => { set.remove(); askAgreed(cell, stops[i], stops[i + 1], l); });
      cell.append(el('div', {}, set));
      body.append(el('tr', {}, cell,
        el('td', { className: 'num', textContent: number(lv.nm) }),
        el('td', { className: 'num', textContent: lv.days === null ? '' : lv.days.toFixed(1) })));
    });
    box.append(el('table', {}, el('thead', {}, el('tr', {},
      el('th', { textContent: 'Leg' }), el('th', { className: 'num', textContent: unit() }),
      el('th', { className: 'num', textContent: 'Days' }))), body));
    if (r.passages.length) {
      box.append(el('p', { className: 'muted', textContent: `Passes: ${r.passages.map((p) => LABEL[p]).join(', ')}` }));
    }
    const far = r.legs.flatMap((l, i) => [[l.accessNm[0], stops[i]], [l.accessNm[1], stops[i + 1]]])
      .filter(([nm]) => nm > 60).map(([, s]) => s.name);
    if (far.length) {
      box.append(el('p', { className: 'warn', textContent: `${[...new Set(far)].join(', ')} is far from a mapped sea lane, so this distance is less certain.` }));
    }
    const save = el('button', { type: 'button', className: 'quiet', id: 'export', textContent: 'Download CSV' });
    save.addEventListener('click', () => download(r, stops));
    box.append(save);
  }

  function download(r, stops) {
    const cell = (x) => `"${String(x).replace(/"/g, '""')}"`;
    const rows = [['From', 'To', 'Distance nm', 'Distance km', 'Sea margin %', 'Speed knots', 'Days', 'Route', 'Basis']];
    r.legs.forEach((l, i) => {
      const v = voyage(legNm(r, i), settings());
      rows.push([portLabel(stops[i]), portLabel(stops[i + 1]), v.nm.toFixed(1), v.km.toFixed(1),
        settings().marginPct, settings().speed, v.days === null ? '' : v.days.toFixed(2), routeName(l),
        agreed[agreedKey(stops[i], stops[i + 1], l)] ? 'Agreed' : 'Calculated']);
    });
    saveFile(rows.map((x) => x.map(cell).join(',')).join('\r\n'), 'sea-distance.csv', 'text/csv');
  }

  function saveLink() {
    const q = new URLSearchParams();
    state.stops.forEach((s) => s && q.append('p', s.code ? `${s.code}|${s.name}` : `${s.lat},${s.lon}`));
    q.set('avoid', [...state.avoid].join('.'));
    history.replaceState(null, '', `#${q}`);
  }

  function loadLink() {
    const q = new URLSearchParams(location.hash.slice(1));
    const found = q.getAll('p').map((v) => {
      const [code, name] = v.split('|');
      return ports.find((p) => p.code === code && (!name || p.name === name)) || search(v)[0];
    }).filter(Boolean);
    if (found.length) state.stops = found.length > 1 ? found : [found[0], null];
    if (q.has('avoid')) state.avoid = new Set(q.get('avoid').split('.').filter((p) => LABEL[p]));
  }

  const map = L.map('map', { worldCopyJump: false, minZoom: 1, maxZoom: 9, zoomControl: false, attributionControl: true })
    .setView([18, 30], 2);
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  map.attributionControl.setPrefix('').addAttribution('Land: Natural Earth. Sea lanes: searoute, Eurostat, ORNL. Not for navigation.');
  const world = topojson.feature(LAND_TOPOLOGY, LAND_TOPOLOGY.objects.countries);
  world.features.forEach(({ geometry: g }) => {
    g.coordinates = g.type === 'Polygon' ? g.coordinates.map(window.SeaRouter.unwrapRing)
      : g.coordinates.map((poly) => poly.map(window.SeaRouter.unwrapRing));
  });
  const canvas = L.canvas({ padding: 0.3 });
  [-360, 0, 360].forEach((shift) => L.geoJSON(world, {
    renderer: canvas, interactive: false,
    coordsToLatLng: (c) => L.latLng(c[1], c[0] + shift),
    style: { color: '#c3c9c6', weight: 0.6, fillColor: '#f7f5ef', fillOpacity: 1 },
  }).addTo(map));
  const drawing = L.layerGroup().addTo(map);

  function drawMap(fit) {
    drawing.clearLayers();
    const stops = state.stops.filter(Boolean);
    const draw = (r, style) => {
      const path = unwrap(r.legs.flatMap((l) => l.path)).map(([x, y]) => [y, x]);
      [-360, 0, 360].forEach((s) =>
        L.polyline(path.map(([y, x]) => [y, x + s]), { interactive: false, ...style }).addTo(drawing));
      return path;
    };
    const smooth = (r) => ({ ...r, legs: r.legs.map((l) => ({ ...l, path: window.SeaRouter.densify(l.path, 60) })) });
    state.options.forEach((o, i) => i !== state.chosen && draw(smooth(o), { color: '#6f858d', weight: 1.5, dashArray: '5 5' }));
    const chosen = state.options[state.chosen];
    const path = chosen ? draw(smooth(chosen), { color: '#b3401f', weight: 3 }) : null;
    stops.forEach((s) => [-360, 0, 360].forEach((k) =>
      L.circleMarker([s.lat, s.lon + k], { radius: 5, color: '#fff', weight: 2, fillColor: '#14262e', fillOpacity: 1 })
        .bindTooltip(portLabel(s)).addTo(drawing)));
    if (fit && path) map.fitBounds(L.latLngBounds(path), { padding: [40, 40], animate: false });
    else if (fit && stops.length) map.setView([stops[0].lat, stops[0].lon], 4, { animate: false });
  }

  $('passages').append(...PASSAGES.map(([id, label]) => {
    const box = el('input', { type: 'checkbox' });
    box.dataset.id = id;
    box.addEventListener('change', () => {
      if (box.checked) state.avoid.delete(id);
      else state.avoid.add(id);
      state.chosen = 0;
      calculate();
    });
    return el('label', {}, box, label);
  }));
  $('add').addEventListener('click', () => {
    state.stops.push(null);
    drawStops();
    $('stops').lastElementChild.querySelector('input').focus();
  });
  $('reverse').addEventListener('click', () => { state.stops.reverse(); drawStops(); calculate(); });
  $('clear').addEventListener('click', () => { state.stops = [null, null]; drawStops(); calculate(); });
  ['speed', 'margin', 'depart', 'unit'].forEach((id) => $(id).addEventListener('input', () => {
    if (state.options.length) render(false);
    drawAgreed();
  }));

  $('agreed-save').addEventListener('click', () =>
    saveFile(JSON.stringify(agreed, null, 2), 'agreed-distances.json', 'application/json'));
  $('agreed-load').addEventListener('click', () => $('agreed-file').click());
  $('agreed-file').addEventListener('change', (ev) => {
    if (ev.target.files[0]) loadAgreed(ev.target.files[0]);
    ev.target.value = '';
  });

  addSupplied();
  loadLink();
  document.querySelectorAll('#passages input').forEach((b) => { b.checked = !state.avoid.has(b.dataset.id); });
  drawStops();
  drawAgreed();
  calculate();
})();
