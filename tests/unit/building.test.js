const test = require('node:test');
const assert = require('node:assert/strict');
const { game } = require('../helpers/game');

const key = 'dsu.buildbot.queueTemplate.de123.3';
async function queue(t) {
  const store = { 'dsu.buildbot.selected.de123.2': 3, [key]: [...Array(19).fill('0'), '-'] };
  const ctx = game(t, 'screen=main', '<div id="content_value"><table></table></div>', store);
  const { w, run, clock } = ctx;
  w.SettingsHelper = { getBuildConf: () => ({ stone: { max_level: 7 } }) };
  run('modules/buildQueue.js');
  run('modules/buildQueue.js');
  await clock.tickAsync(1);
  return ctx;
}

test('build queue restores legacy templates, enforces world limits and fills across rows', async t => {
  const { w, $, clock, store } = await queue(t);
  const size = () => $('td[role=tkk-element] i').length;
  assert.equal($('#tkk-template').val(), '3');
  assert.equal(size(), 19);
  w.prompt = () => '<b>mine</b>';
  $('#tkk-rename').trigger('click');
  await clock.tickAsync(1);
  assert.equal($('#tkk-template option:selected').text(), '<b>mine</b>');
  function target(level) {
    w.prompt = () => level;
    $('#tkk-drag-1').trigger($.Event('dblclick', { shiftKey: true }));
  }
  target('8');
  assert.ok(w.lastAlert);
  assert.equal(size(), 19);
  target('5');
  assert.equal(size(), 24);
  $('#tkk-save').click();
  await clock.tickAsync(1);
  assert.equal(store[key].length, 40);
  assert.deepEqual(store[key].slice(19, 24), Array(5).fill('1'));
  assert.equal($('#tkk-template option:selected').text(), '<b>mine</b>');
});

test('bad queue imports preserve data and numeric templates round-trip through export', async t => {
  const { $, clock, store } = await queue(t);
  const before = structuredClone(store[key]);
  let file = 'invalid';
  Object.defineProperty($('#tkk-file')[0], 'files', { value: [{ text: async () => file }] });
  $('#tkk-import').click();
  await clock.tickAsync(1);
  assert.deepEqual(store[key], before);
  file = '[0,1,"-",4]';
  $('#tkk-import').click();
  await clock.tickAsync(1);
  assert.deepEqual(store[key], JSON.parse(file));
  assert.equal(decodeURIComponent($('#tkk-export').attr('href').split(',')[1]), file);
});

test('build annotations preserve the native controls and click listeners', t => {
  const { d, w, run } = game(t, 'screen=main', `
    <table><tbody id="buildqueue"><tr class="buildorder_farm">
      <td><button>Stufe 5</button></td><td>00:05:00</td>
      <td><button class="btn-instant">OK</button></td>
    </tr></tbody></table>`);
  w.ScriptAPI = { register() {} };
  for (const type of ['server', 'unit', 'building']) w.localStorage[type + '_settings_de123'] = '{}';
  let clicks = 0;
  const old = [...d.querySelectorAll('button')];
  for (const button of old) button.onclick = () => clicks++;
  run('modules/buildHelper.js');
  assert.match(d.querySelector('#xd_custom').textContent, /\d+/);
  const current = [...d.querySelectorAll('button')];
  assert.equal(current[0], old[0]);
  assert.equal(current[1], old[1]);
  current.forEach(button => button.click());
  assert.equal(clicks, 2);
});
