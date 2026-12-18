const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('../helpers/loader');
const { game } = require('../helpers/game');
const { massScreen, singleScreen } = require('../helpers/scavenge');

const village = { village_id: 2, unit_counts_home: { spear: 50 }, options: {} };

async function rally(t, mode, body) {
  const html = `
    <div id="topdisplay"><a href="?screen=info_player">Rangliste</a></div>
    <div id="content_value"><br>${body}</div>`;
  return boot(t, 'screen=place&village=2&mode=' + mode, {
    html, execute: true,
    // Use real defaults plus all rally point controls together.
    store: { dsToolsModulePrefsV2: { autoScavenge: true, babaFarmer: true, autoSender: true } },
    setup({ w }) {
      w.ScriptAPI = { register() {} };
      w.game_data.player.name = 'Spieler';
      w.game_data.units = ['spear', 'light'];
      w.localStorage.dsu_scavenger_auto_enabled = 'false';
    },
  });
}

for (const [mode, body] of [
  ['', ''], ['scavenge', singleScreen], ['scavenge_mass', massScreen([village])], ['call', ''],
]) {
  test('full production module set on the rally point / ' + (mode || 'default'), async t => {
    const { d, w, clock } = await rally(t, mode, body);
    await clock.tickAsync(500);
    assert.equal(d.querySelector('#topdisplay a').textContent, 'Spieler (de123)');
    assert.equal(d.querySelectorAll('#ds_notif_ok').length, 1);
    assert.equal(typeof w.UI_LIB.createToggleButton, 'function');
    assert.equal(typeof w.DATEPICKER.mount, 'function');
    assert.equal(d.querySelectorAll('#dsu-auto-toggle').length, 1);
    assert.equal(d.querySelectorAll('#ds-mass-scav-auto-box').length, 1);
    assert.equal(d.querySelectorAll('#dsu-baba-toggle').length, mode ? 0 : 1);
    assert.equal(!!w.DSScavenger?.isReady(), mode === 'scavenge');
    assert.equal(!!w.DSMassScavenger?.isReady(), mode === 'scavenge_mass');
    if (mode === 'call') assert.ok(d.querySelector('#startFilter'));
    assert.equal(w.sessionStorage.getItem('ds_auto_flow'), null);
  });
}

// Known before the refactor: massSupporter.js currently evaluates to an
// uncalled function. Remove .todo when the module starts binding its hotkey.
test.todo('mass support handles S on the call page', async t => {
  // An already open panel keeps this check independent of the remote stylesheet.
  const { w, d } = await rally(t, 'call', '<div id="div_container"></div>');
  const event = new w.KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true });
  d.dispatchEvent(event);
  assert.ok(event.defaultPrevented, 'The mass support shortcut was not registered');
});

test('mass support arrival filter keeps in-window troops and hides villages with no match', async t => {
  const { d, w, clock } = await rally(t, 'call', `
    <input id="place_call_select_all" type="checkbox">
    <table id="village_troup_list">
      <tr><td data-unit="spear" data-title="Laufzeit:00:15:00"><input class="call-unit-box" value="10"></td>
          <td data-unit="sword" data-title="Laufzeit:00:45:00"><input class="call-unit-box" value="10"></td></tr>
      <tr><td data-unit="spear" data-title="Laufzeit:01:00:00"><input class="call-unit-box" value="10"></td></tr>
    </table>`);
  const filter = d.querySelector('#startFilter');
  filter.click();
  assert.ok(d.querySelector('#msg').textContent);
  const pad = n => String(n).padStart(2, '0');
  for (const [name, minutes] of [['Start', 5], ['End', 30]]) {
    const time = new Date(clock.now + minutes * 60_000);
    d.querySelector('#supFilter' + name + 'Date').value =
      [time.getFullYear(), pad(time.getMonth() + 1), pad(time.getDate())].join('-');
    d.querySelector('#supFilter' + name + 'Time').value =
      [pad(time.getHours()), pad(time.getMinutes())].join(':');
  }
  filter.click();
  assert.deepEqual(Array.from(d.querySelectorAll('.call-unit-box'), el => el.disabled), [false, true, true]);
  assert.equal(d.querySelector('#village_troup_list tr:last-child').style.display, 'none');
  assert.ok(JSON.parse(w.localStorage.supFilter).endTime);
});

test('map distance tool restores native controls, computes travel time and reuses world data', async t => {
  const { w, d, run, clock } = game(t, 'screen=map', '<div id="map_whole"></div>');
  const original = { onClick() {}, spawnSector() {} };
  const handler = { ...original };
  w.TWMap = {
    mapHandler: handler, reload() {},
    villages: { 500500: { id: 1, xy: 500500 }, 503504: { id: 2, xy: 503504 } },
  };
  const requests = [];
  w.fetch = async url => {
    requests.push(url);
    return { text: async () => '<config><spear><speed>18</speed></spear><militia><speed>0</speed></militia></config>' };
  };
  run('modules/mapDistanceCalculator.js');
  const toggle = () => d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'x' }));
  for (let i = 0; i < 2; i++) {
    toggle();
    assert.notEqual(handler.onClick, original.onClick);
    handler.onClick(500, 500);
    handler.onClick(503, 504);
    await clock.tickAsync(5);
    const cells = d.querySelectorAll('#VillageDistanceCalculatorBody td');
    assert.equal(cells.length, 1);
    assert.equal(cells[0].textContent, '01:30:00');
    toggle();
    assert.equal(d.querySelector('#VillageDistanceCalculatorTable'), null);
    assert.equal(handler.onClick, original.onClick);
    assert.equal(handler.spawnSector, original.spawnSector);
  }
  assert.equal(requests.length, 1);
  assert.match(requests[0], /interface\.php\?func=get_unit_info$/);
});
