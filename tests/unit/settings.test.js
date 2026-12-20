const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('../helpers/loader');
const { manifests, only } = require('../helpers/manifest');

const dsu = 'https://ds-ultimate.de/tools/attackPlanner/32/edit/plan-1_A';
const forge = 'https://twforge.net/worlds/de123/planner/plans/123';
const confirmation = ['ui/toggleButton.js', 'ui/datePicker.js', 'modules/confirmEnhancer.js'];
const sender = 'modules/autoSender.js';
const timing = 'modules/dsUltimateTimingSaver.js';
const ultimate = 'modules/dsUltimateAutoSender.js';
const twForge = 'modules/twForgeAutoSender.js';

async function settings(t, store = { dsToolsModulePrefsV2: only() }) {
  const { w, d, clock } = await boot(t, 'screen=dstools', { store });
  function change(id, label) {
    const checkbox = d.getElementById('m_' + id);
    if (!checkbox.checked) checkbox.click();
    if (label) {
      const mode = checkbox.closest('tr').querySelector('select');
      mode.value = label;
      assert.equal(mode.value, label);
      mode.dispatchEvent(new w.Event('change'));
    }
  }
  async function save() {
    d.querySelector('#ds-tools-save').click();
    await clock.tickAsync(10);
  }
  async function check(query, expected) {
    const { files } = await boot(t, query, { store });
    assert.deepEqual(files.sort(), [...expected].sort(), query);
  }
  return { d, store, change, save, check };
}

for (const [mode, ultimateFiles, forgeFiles, auto] of [
  ['Bestätigungsfenster', [], [], false],
  ['DS-Ultimate · Zeit übernehmen', [timing], [], false],
  ['Auto-Sender · Versandlinks', [], [], true],
  ['Auto-Sender · DS-Ultimate', [timing, ultimate], [], true],
  ['Auto-Sender · TwForge', [], [twForge], true],
  ['Auto-Sender · Beide Planer', [timing, ultimate], [twForge], true],
]) {
  test('saving one command mode loads its complete workflow / ' + mode, async t => {
    const { change, save, check } = await settings(t);
    change('confirmEnhancerMap', mode);
    await save();
    await check('screen=map', confirmation);
    await check('screen=place', auto ? [...confirmation, sender] : confirmation);
    await check(dsu, ultimateFiles);
    await check(forge, forgeFiles);
  });
}

test('disabling a group removes its scripts on every route, including the TwForge planner', async t => {
  const { d, store, save, check } = await settings(t, { dsToolsModulePrefsV2: {
    autoSender: true, timingSaver: true, ultimateAutoSender: true, autoScavenge: true,
  } });
  assert.equal(d.querySelector('#m_confirmEnhancerMap').closest('tr').querySelector('select').value,
    'Auto-Sender · Beide Planer');
  d.querySelector('#ds-tools-disable-all').click();
  await save();
  for (const route of ['screen=map', 'screen=place&mode=scavenge', 'screen=market&mode=resource_balancer', dsu, forge]) {
    await check(route, []);
  }
  const reopened = await settings(t, store);
  reopened.change('confirmEnhancerMap');
  reopened.change('calcScavenge');
  await reopened.save();
  await check(dsu, [timing, ultimate]);
  await check(forge, [twForge]);
  await check('screen=place', [...confirmation, sender, 'modules/scavenger.calc.js', 'modules/scavenger.auto.js']);
});

test('old helper switches cannot break the confirmation window or strand the market link', async t => {
  const store = { dsToolsModulePrefsV2: only('confirmEnhancerMap', 'resBalancer', 'calcScavenge') };
  const { d, change, save, check } = await settings(t, store);
  await check('screen=map', confirmation);
  await check('screen=place', [...confirmation, 'modules/scavenger.calc.js']);
  await check('screen=market', ['menu/resBalancerMenuPoint.js']);
  await check('screen=market&mode=resource_balancer', ['menu/resBalancerMenuPoint.js', 'modules/resBalancer.js']);
  change('calcScavenge', 'Rechner mit Auto-Raubzug');
  d.querySelector('#m_resBalancer').click();
  await save();
  await check('screen=market&mode=resource_balancer', []);
  await check('screen=place&mode=scavenge', [...confirmation, 'modules/scavenger.auto.js', 'modules/scavenger.calc.js']);
});

test('legacy URL overrides stay overridden after the user restores the default', async t => {
  const url = manifests.prod.baseUrl + '/modules/mapTravelRange.js';
  const store = { dsToolsModulePrefs: { [url]: false }, dsToolsModulePrefsV2: { unrelated: true } };
  const { d, change, save } = await settings(t, store);
  assert.equal(d.getElementById('m_mapTravelRange').checked, false);
  change('mapTravelRange');
  await save();
  assert.equal(store.dsToolsModulePrefsV2.unrelated, true);
  assert.equal(store.dsToolsModulePrefsV2.mapTravelRange, true);
  const reopened = await settings(t, store);
  assert.equal(reopened.d.getElementById('m_mapTravelRange').checked, true);
});

test('an incomplete legacy planner configuration does not opt into auto-sending', async t => {
  const store = { dsToolsModulePrefsV2: only('confirmEnhancerMap', 'timingSaver', 'ultimateAutoSender', 'twForgeAutoSender') };
  const { check } = await settings(t, store);
  await check(dsu, [timing]);
  await check(forge, []);
  await check('screen=place', confirmation);
});
