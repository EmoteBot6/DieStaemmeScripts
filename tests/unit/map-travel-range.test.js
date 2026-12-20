const test = require('node:test');
const assert = require('node:assert/strict');
const { game } = require('../helpers/game');

const xml = `<config>
  <light><speed>10</speed></light><ram><speed>30</speed></ram>
  <catapult><speed>30</speed></catapult><archer><speed>18</speed></archer>
  <sword><speed>0</speed></sword><militia><speed>10</speed></militia>
</config>`;

function setup(t) {
  const ctx = game(t, 'screen=map', '<div id="map_wrap"></div><div id="map_legend"></div><input id="chat">');
  const { w, d } = ctx;
  const sectors = {};
  const root = d.querySelector('#map_wrap');
  function addSector(x, y) {
    const node = d.createElement('div');
    node.dataset.x = x;
    node.dataset.y = y;
    sectors[x + '_' + y] = {
      x, y,
      appendElement(el, dx, dy) {
        assert.equal(dx, 0);
        assert.equal(dy, 0);
        node.append(el);
      },
    };
    root.append(node);
    return node;
  }
  w.game_data.units = ['light', 'ram', 'catapult', 'sword', 'militia'];
  const map = { _visibleSectors: sectors, sectorSize: 5, scale: [53, 38] };
  const handler = { onClick() {}, spawnSector() {} };
  w.TWMap = { map, mapHandler: { ...handler } };
  const requests = [];
  w.fetch = async url => {
    requests.push(url);
    return { ok: true, text: async () => xml };
  };
  const key = (target = d, options = {}) => target.dispatchEvent(
    new w.KeyboardEvent('keydown', { key: 'f', bubbles: true, cancelable: true, ...options }));
  function duration(...parts) {
    const fields = d.querySelectorAll('#ds-map-range input[type="number"]');
    parts.forEach((v, i) => { fields[i].value = v; });
    fields[0].dispatchEvent(new w.Event('input', { bubbles: true }));
  }
  const check = id => d.querySelector(`#ds-map-range input[value="${id}"]`).click();
  ctx.run('modules/mapTravelRange.js');
  return { ...ctx, map, handler, requests, root, addSector, key, duration, check };
}

test('F draws only exposed tile edges across sector seams at one hour', async t => {
  const { w, d, clock, addSector, requests, handler, key, check } = setup(t);
  for (let x = 490; x < 510; x += 5) {
    for (let y = 490; y < 510; y += 5) addSector(x, y);
  }
  assert.equal(requests.length, 0);
  key();
  await clock.tickAsync(1);
  const boxes = [...d.querySelectorAll('#ds-map-range input[type="checkbox"]')];
  assert.deepEqual(boxes.map(input => input.value), ['light', 'ram', 'catapult']);
  assert.equal(d.querySelector('.ds-range-overlay'), null);
  check('light');
  check('ram');
  check('catapult');

  // Compare every rendered tile edge with the complete boundary of each disc.
  for (const [box, radius] of [[boxes[0], 6], [boxes[1], 2]]) {
    const color = box.parentElement.style.getPropertyValue('--range-color');
    const actual = [];
    for (const path of d.querySelectorAll(`.ds-range-overlay path[stroke="${color}"]`)) {
      const { x, y } = path.closest('[data-x]').dataset;
      for (const [, left, top, direction, length] of path.getAttribute('d').matchAll(/M(\d+) (\d+)([hv])(\d+)/g)) {
        assert.equal(Number(length), direction === 'h' ? 53 : 38);
        actual.push([x - 500 + left / 53, y - 500 + top / 38, direction]);
      }
    }
    const expected = [];
    const inside = (x, y) => x * x + y * y <= radius * radius;
    for (let x = -radius; x <= radius + 1; x++) {
      for (let y = -radius; y <= radius + 1; y++) {
        if (inside(x, y) !== inside(x - 1, y)) expected.push([x, y, 'v']);
        if (inside(x, y) !== inside(x, y - 1)) expected.push([x, y, 'h']);
      }
    }
    assert.deepEqual(actual.sort(), expected.sort());
  }
  assert.equal(boxes[1].parentElement.style.cssText, boxes[2].parentElement.style.cssText);
  key();
  assert.equal(d.querySelector('#ds-map-range, .ds-range-overlay'), null);
  assert.deepEqual(w.TWMap.mapHandler, handler);
  assert.deepEqual(requests, ['/interface.php?func=get_unit_info']);
});

test('world speeds, second rounding, coincident borders and invalid durations', async t => {
  const { d, clock, key, check, duration, addSector } = setup(t);
  addSector(498, 498);
  key();
  await clock.tickAsync(1);
  check('light');
  check('ram');
  duration(0, 0, 1);
  assert.equal(d.querySelectorAll('path[stroke-dasharray]').length, 2);
  check('ram');
  // 600 * sqrt(2) rounds to 849 seconds. The diagonal fits at 14:09.
  duration(0, 14, 8);
  assert.match(d.querySelector('path[stroke]').getAttribute('d'), /M106 38h53/);
  duration(0, 14, 9);
  assert.match(d.querySelector('path[stroke]').getAttribute('d'), /M53 38h53/);
  // The opposite rounding case at (2, 2) is 1697.056... seconds.
  duration(0, 28, 17);
  assert.match(d.querySelector('path[stroke]').getAttribute('d'), /M0 0h53/);
  for (const hours of [0, -1, 0.1, '']) {
    duration(hours, 0, 0);
    assert.equal(d.querySelector('.ds-range-overlay'), null);
    assert.match(d.querySelector('[role="status"]').textContent, /Laufzeit/);
  }
  duration(1, 0, 0);
  check('light');
  assert.equal(d.querySelector('.ds-range-overlay'), null);
});

test('F ignores typing and modifiers, redraws on map changes and works without tooltips', async t => {
  const { w, d, clock, key, check, map, addSector, requests } = setup(t);
  key(d.getElementById('chat'));
  for (const option of ['repeat', 'ctrlKey', 'altKey', 'metaKey', 'isComposing']) key(d, { [option]: true });
  assert.equal(d.querySelector('#ds-map-range'), null);
  key(d, { key: 'F' });
  await clock.tickAsync(1);
  check('light');
  const sector = addSector(505, 500);
  await clock.tickAsync(1);
  assert.equal(sector.querySelectorAll('.ds-range-overlay').length, 1);
  map.scale = [26.5, 19];
  w.game_data.village = { x: 506, y: 501 };
  const next = addSector(510, 500);
  await clock.tickAsync(1);
  assert.equal(d.querySelector('[data-origin]').textContent, '506|501');
  assert.equal(next.querySelector('.ds-range-overlay').getAttribute('width'), '132.5');
  assert.match(next.querySelector('path[stroke]').getAttribute('d'), /M79.5 19v19/);
  d.querySelector('#ds-map-range button').click();
  addSector(500, 500);
  await clock.tickAsync(1);
  assert.equal(d.querySelector('.ds-range-overlay'), null);
  key();
  assert.ok(d.querySelector('.ds-range-overlay'));
  assert.equal(requests.length, 1);
});

test('panning away retires cached tiles, including when a whole sector is in reach', async t => {
  const { root, clock, key, check, duration, addSector, map } = setup(t);
  const node = addSector(500, 500);
  key();
  await clock.tickAsync(1);
  duration(2, 0, 0);
  check('light');
  assert.ok(node.querySelector('path[fill]'));
  assert.equal(node.querySelector('path[stroke]'), null);
  const sector = map._visibleSectors['500_500'];
  delete map._visibleSectors['500_500'];
  node.remove();
  await clock.tickAsync(1);
  assert.equal(node.querySelector('.ds-range-overlay'), null);
  duration(0, 10, 0);
  map._visibleSectors['500_500'] = sector;
  root.append(node);
  await clock.tickAsync(1);
  assert.equal(node.querySelectorAll('.ds-range-overlay').length, 1);
  assert.ok(node.querySelector('path[stroke]'));
});

test('failed world data can be retried and a late response never reopens a closed panel', async t => {
  const { w, d, clock, key, addSector } = setup(t);
  addSector(500, 500);
  w.fetch = async () => ({ ok: false, status: 503 });
  key();
  await clock.tickAsync(1);
  assert.match(d.querySelector('[role="status"]').textContent, /nicht geladen/);
  key();
  let resolve;
  w.fetch = () => new Promise(done => { resolve = done; });
  key();
  key();
  resolve({ ok: true, text: async () => xml });
  await clock.tickAsync(1);
  assert.equal(d.querySelector('#ds-map-range, .ds-range-overlay'), null);
  key();
  assert.equal(d.querySelectorAll('#ds-map-range input[type="checkbox"]').length, 3);
});
