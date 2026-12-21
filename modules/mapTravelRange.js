(function (win) {
  'use strict';
  if (new URL(location.href).searchParams.get('screen') !== 'map') return;

  const ui = window.DSUI ||= {};
  const tools = ui.mapTools ||= document.createElement('div');
  if (tools.querySelector('#ds-range-toggle')) return;

  const names = {
    spear: 'Speerträger', sword: 'Schwertkämpfer', axe: 'Axtkämpfer', archer: 'Bogenschütze',
    spy: 'Späher', light: 'Leichte Kavallerie', marcher: 'Berittener Bogenschütze',
    heavy: 'Schwere Kavallerie', ram: 'Rammbock', catapult: 'Katapult',
    knight: 'Paladin', snob: 'Adelsgeschlecht',
  };
  const colors = [
    '#c4ff47', '#ff9632', '#ff67ba', '#00e5ff', '#b490ff', '#ffe443',
    '#51ffb2', '#ff5757', '#75a9ff', '#ffffff', '#de8c4c', '#ce66ef',
  ];
  const game = () => typeof game_data !== 'undefined' ? game_data : win.game_data;
  const getMap = () => typeof TWMap !== 'undefined' ? TWMap : win.TWMap;

  const button = document.createElement('button');
  button.id = 'ds-range-toggle';
  button.type = 'button';
  button.setAttribute('aria-pressed', 'false');
  button.setAttribute('aria-keyshortcuts', 'F');
  button.innerHTML = '<strong>Reichweite</strong><kbd>F</kbd>';
  tools.append(button);

  const panel = document.createElement('section');
  panel.className = 'ds-auto-panel';
  panel.id = 'ds-map-range';
  panel.setAttribute('aria-label', 'Reichweite');
  panel.innerHTML = `
    <div class="ds-range-header">
      <strong>Reichweite</strong>
      <button type="button" aria-label="Reichweite schließen" title="Schließen (F)">×</button>
    </div>
    <div>Startdorf <strong data-origin></strong></div>
    <div class="ds-auto-range ds-duration">
      <label>Stunden<input type="number" min="0" value="1" required></label>
      <label>Minuten<input type="number" min="0" value="0" required></label>
      <label>Sekunden<input type="number" min="0" value="0" required></label>
    </div>
    <div class="ds-range-units"></div>
    <small role="status"></small>
  `;
  const fields = [...panel.querySelectorAll('input')];
  const unitList = panel.querySelector('.ds-range-units');
  const status = panel.querySelector('[role="status"]');
  const origin = panel.querySelector('[data-origin]');
  const choices = [];
  let loading = false;

  async function loadUnits() {
    if (loading || choices.length) return;
    loading = true;
    status.textContent = 'Einheiten werden geladen …';
    try {
      const response = await fetch('/interface.php?func=get_unit_info');
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const xml = new DOMParser().parseFromString(await response.text(), 'text/xml');
      if (window.DS_BotGuard?.isActive()) return;
      const available = game()?.units;
      const bySpeed = new Map();
      for (const unit of xml.querySelectorAll('config > *')) {
        const id = unit.localName;
        if (!Object.hasOwn(names, id) || (Array.isArray(available) && !available.includes(id))) continue;
        const speed = Number(unit.querySelector('speed')?.textContent);
        if (!Number.isFinite(speed) || speed <= 0) continue;

        // Equal speeds share a color and a single boundary.
        if (!bySpeed.has(speed)) bySpeed.set(speed, colors[bySpeed.size]);
        const color = bySpeed.get(speed);
        const row = document.createElement('label');
        row.style.setProperty('--range-color', color);
        row.innerHTML = `
          <input type="checkbox" value="${id}">
          <img src="/graphic/unit/unit_${id}.webp" width="18" height="18" alt="">
          <span>${names[id]}</span>
        `;
        unitList.append(row);
        choices.push({ input: row.querySelector('input'), speed, color });
      }
      if (!choices.length) throw new Error('Keine Einheitendaten');
      if (panel.isConnected) refresh();
    } catch (error) {
      if (error.name === 'AbortError') return;
      console.warn('[Reichweite]', error);
      status.textContent = 'Einheiten konnten nicht geladen werden. Zum erneuten Laden das Fenster neu öffnen.';
    } finally {
      loading = false;
    }
  }

  // Check neighbours in world coordinates, even across a sector border.
  // Match the distance calculator's rounding to the nearest whole second.
  function drawSector(layer, sector, view) {
    const { x, y, width, height, size, seconds, ranges } = view;
    const edges = new Map();
    const fills = new Map();
    function edge(path, color) {
      if (!edges.has(path)) edges.set(path, []);
      edges.get(path).push(color);
    }

    for (const [speed, color] of ranges) {
      const reachable = (dx, dy) => Math.round(60 * (Math.sqrt(dx * dx + dy * dy) * speed)) <= seconds;
      let area = '';
      for (let i = 0; i < size; i++) {
        const dx = sector.x - x + i;
        for (let j = 0; j < size; j++) {
          const dy = sector.y - y + j;
          if (!reachable(dx, dy)) continue;
          const left = i * width, top = j * height;
          area += `M${left} ${top}h${width}v${height}h-${width}Z`;
          if (!reachable(dx - 1, dy)) edge(`M${left} ${top}v${height}`, color);
          if (!reachable(dx + 1, dy)) edge(`M${left + width} ${top}v${height}`, color);
          if (!reachable(dx, dy - 1)) edge(`M${left} ${top}h${width}`, color);
          if (!reachable(dx, dy + 1)) edge(`M${left} ${top + height}h${width}`, color);
        }
      }
      if (area) fills.set(color, area);
    }

    layer.replaceChildren();
    if (!fills.size) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'ds-range-overlay');
    svg.setAttribute('width', width * size);
    svg.setAttribute('height', height * size);
    svg.style.overflow = 'visible';
    svg.style.display = 'block';
    svg.setAttribute('fill', 'none');
    for (const [color, area] of fills) {
      const tint = document.createElementNS(svg.namespaceURI, 'path');
      tint.setAttribute('d', area);
      tint.setAttribute('fill', color);
      tint.setAttribute('fill-opacity', Math.min(0.09, 0.3 / ranges.size));
      svg.append(tint);
    }

    // Keep both colors visible where two different ranges share a tile edge.
    const paths = new Map();
    for (const [segment, strokes] of edges) {
      const key = strokes.join(',');
      paths.set(key, (paths.get(key) || '') + segment);
    }
    for (const [key, d] of paths) {
      const strokes = key.split(',');
      const line = document.createElementNS(svg.namespaceURI, 'path');
      line.setAttribute('d', d);
      line.setAttribute('stroke', '#212121');
      line.setAttribute('stroke-width', '5');
      svg.append(line);
      strokes.forEach((color, i) => {
        const path = line.cloneNode();
        path.setAttribute('stroke', color);
        path.setAttribute('stroke-width', '3');
        if (strokes.length === 1) {
          path.setAttribute('stroke-linecap', 'square');
        } else {
          const dash = Math.min(7, width / strokes.length, height / strokes.length);
          path.setAttribute('stroke-dasharray', `${dash} ${dash * (strokes.length - 1)}`);
          path.setAttribute('stroke-dashoffset', -i * dash);
        }
        svg.append(path);
      });
    }
    layer.append(svg);
  }

  // Let TWMap position and retire the layers just like its other sector elements.
  // Observing newly loaded sectors leaves spawnSector and onClick to L, B and X.
  const layers = new WeakMap();
  const observer = new MutationObserver(refresh);
  let drawn = new Map();
  function retireLayers(current = new Map()) {
    // The game can cache detached sectors and put them back after a pan.
    for (const layer of drawn.keys()) {
      if (!current.has(layer)) layer.replaceChildren();
    }
    drawn = current;
  }

  function refresh() {
    const tw = getMap();
    const map = tw?.map;
    const village = game()?.village;
    const x = Number(village?.x), y = Number(village?.y);
    const [width, height] = map?.scale || tw?.tileSize || [];
    const size = map?.sectorSize || tw?.mapSubSectorSize;
    const sectors = map?._visibleSectors || map?._loadedSectors;
    const [h, m, s] = fields.map(field => field.valueAsNumber);
    const seconds = h * 3600 + m * 60 + s;
    const ranges = new Map();
    for (const { input, speed, color } of choices) {
      if (input.checked) ranges.set(speed, color);
    }
    const coords = Number.isInteger(x) && Number.isInteger(y) ? `${x}|${y}` : '';
    origin.textContent = coords;
    if (!choices.length) return;
    if (!coords || !sectors || !size || !width || !height) {
      status.textContent = 'Karte oder Startdorf nicht verfügbar.';
    } else if (fields.some(field => !field.validity.valid) || !Number.isSafeInteger(seconds) || seconds <= 0) {
      status.textContent = 'Bitte eine positive Laufzeit in ganzen Zahlen eingeben.';
    } else {
      status.textContent = ranges.size ? '' : 'Einheiten auswählen, um die Reichweite zu sehen.';
    }
    if (status.textContent) {
      retireLayers();
      return;
    }

    const key = [coords, width, height, size, seconds, ...ranges.keys()].join('/');
    const view = { x, y, width, height, size, seconds, ranges };
    const current = new Map();
    for (const sector of Object.values(sectors)) {
      if (!sector?.appendElement) continue;
      let layer = layers.get(sector);
      if (!layer?.isConnected) {
        layer = document.createElement('div');
        layer.style.cssText = 'position:absolute;pointer-events:none;z-index:11';
        layer.setAttribute('aria-hidden', 'true');
        sector.appendElement(layer, 0, 0);
        layers.set(sector, layer);
      }
      const sectorKey = `${sector.x}/${sector.y}/${key}`;
      current.set(layer, sectorKey);
      if (drawn.get(layer) !== sectorKey) drawSector(layer, sector, view);
    }
    retireLayers(current);
  }

  function toggle() {
    if (window.DS_BotGuard?.isActive()) return;
    if (panel.isConnected) {
      observer.disconnect();
      retireLayers();
      panel.remove();
      button.setAttribute('aria-pressed', 'false');
      return;
    }
    if (ui.appendPanel) ui.appendPanel(panel);
    else document.body.append(panel);
    button.setAttribute('aria-pressed', 'true');
    const mapRoot = document.querySelector('#map_wrap, #map_container, #map_whole');
    if (mapRoot) observer.observe(mapRoot, { childList: true, subtree: true });
    refresh();
    loadUnits();
  }

  panel.addEventListener('input', refresh);
  panel.querySelector('button').addEventListener('click', toggle);
  button.addEventListener('click', toggle);
  document.addEventListener('keydown', event => {
    if (window.DS_BotGuard?.isActive()) return;
    if (event.key?.toLowerCase() !== 'f' || event.repeat || event.isComposing ||
        event.ctrlKey || event.altKey || event.metaKey || event.defaultPrevented) return;
    if (event.target.isContentEditable ||
        event.target.closest?.('input:not([type="checkbox"]), textarea, select')) return;
    event.preventDefault();
    toggle();
  });
})(typeof unsafeWindow !== 'undefined' ? unsafeWindow : window);
