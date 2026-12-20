const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('../helpers/loader');
const { entries, manifests, only } = require('../helpers/manifest');

const modules = entries(manifests.prod.routes);
const byFile = new Map(modules.map(entry => [entry.url, entry.id]));
const globals = ['baseUI', 'incOrganizer', 'notification'];
const shared = ['toggleButtonMap', 'datePickerMap', 'confirmEnhancerMap'];
const rally = [...shared, 'calcScavenge', 'calcMassScavenge', 'massSupportFilter'];

for (const [query, expected] of [
  ['screen=overview', []],
  ['screen=place&village=13366', rally],
  ['mode=call&screen=place', [...rally, 'massSupporter']],
  ['screen=map', [...shared, 'tooltip', 'pickVillages', 'mapDistanceCalculator', 'mapTravelRange']],
  ['screen=main', ['buildHelper']],
  ['screen=overview_villages', ['overviewCombined', 'incRenamer']],
  ['screen=market', ['resBalancerMenu']],
  ['screen=market&mode=call', ['resBalancerMenu', 'addUpRessources']],
  ['screen=market&mode=resource_balancer', ['resBalancerMenu', 'resBalancer']],
  ['mode=members&village=3&screen=ally', ['tribeStats']],
  ['screen=info_ally&village=3', ['tribeStats']],
  ['screen=ally&mode=forum', []],
  ['screen=info_player', ['playerInfoTools']],
  ['screen=info_village', ['singleVillageSnipe', 'ressourceSenderSingle']],
  ['screen=report', []],
  ['screen=train&mode=mass', []],
  ['screen=am_farm', []],
]) {
  test('default modules for ' + query, async t => {
    const { files } = await boot(t, query);
    assert.deepEqual(files.map(file => byFile.get(file)).sort(), [...globals, ...expected].sort());
  });
}

for (const [url, expected] of [
  ['https://twforge.net/worlds/de123/planner/plans/123', ['twForgeAutoSender']],
  ['https://twforge.net/worlds/de123/planner/plans/', []],
  ['https://ds-ultimate.de/tools/attackPlanner/32/edit/plan-1_A', ['timingSaver', 'ultimateAutoSender']],
  ['https://ds-ultimate.de/tools/attackPlanner/32/', []],
]) {
  test('planner route ' + url, async t => {
    const store = { dsToolsModulePrefsV2: only('confirmEnhancerMap', 'autoSender', 'timingSaver', 'ultimateAutoSender', 'twForgeAutoSender') };
    const { files } = await boot(t, url, { store });
    assert.deepEqual(files.map(file => byFile.get(file)).sort(), expected);
  });
}

test('environment query overrides storage and selects the matching asset base', async t => {
  const store = { dsToolsEnv: 'prod' };
  const ctx = await boot(t, 'screen=overview&dstools_env=dev', { env: 'dev', store });
  assert.equal(store.dsToolsEnv, 'dev');
  assert.equal(ctx.w.DS_ASSETS_BASE, manifests.dev.assetsBase);
  const next = await boot(t, 'screen=overview', { env: 'dev', store });
  assert.equal(next.w.DS_ENV, 'dev');
  assert.deepEqual(next.files, ctx.files);
});

test('current preferences win over legacy URLs and legacy settings win over defaults', async t => {
  const prefix = manifests.prod.baseUrl + '/modules/';
  const store = {
    dsToolsModulePrefs: {
      [prefix + 'tribeStats.js']: false,
      [prefix + 'incReminder.js']: true,
      [prefix + 'baseUI.js']: false,
    },
    dsToolsModulePrefsV2: { baseUI: true, notification: false },
  };
  const { files } = await boot(t, 'screen=ally&mode=members', { store });
  assert.deepEqual(files.map(file => byFile.get(file)).sort(), ['baseUI', 'incOrganizer', 'incReminder']);
});

test('settings isolate the page, list each feature once and persist only overrides', async t => {
  const url = 'https://example.invalid/?x="><strong id="unexpected">test</strong>';
  const store = { dsToolsUserSettings: { incWebhookURL: url, other: 42 } };
  const { w, d, files, clock } = await boot(t, 'screen=dstools', {
    html: '<div id="content_value"></div>', store,
  });
  assert.deepEqual(files, []);
  const boxes = [...d.querySelectorAll('input[data-id]')];
  const helpers = ['toggleButtonMap', 'datePickerMap', 'autoSender', 'timingSaver', 'ultimateAutoSender',
    'twForgeAutoSender', 'autoScavenge', 'resBalancerMenu'];
  const visible = new Set(modules.map(entry => entry.id).filter(id => !helpers.includes(id)));
  assert.deepEqual(boxes.map(box => box.dataset.id).sort(), [...visible].sort());
  assert.ok(boxes.every(box => box.labels.length === 1));
  const field = d.querySelector('#ds-setting-incWebhookURL');
  assert.equal(field.value, url);
  assert.equal(d.querySelector('#unexpected'), null);
  field.value = '  https://example.invalid/hook  ';
  d.querySelector('#ds-tools-disable-all').click();
  assert.ok(boxes.every(box => !box.checked));
  d.querySelector('#ds-tools-enable-all').click();
  assert.ok(boxes.every(box => box.checked));
  for (const box of boxes) {
    box.checked = modules.find(entry => entry.id === box.dataset.id).defaultEnabled;
  }
  d.querySelector('[data-id="tribeStats"]').click();
  const mode = d.querySelector('#m_calcScavenge').closest('tr').querySelector('select');
  mode.selectedIndex = 1;
  mode.dispatchEvent(new w.Event('change'));
  d.querySelector('#ds-tools-save').click();
  await clock.tickAsync(10);
  assert.deepEqual(store.dsToolsUserSettings, { incWebhookURL: 'https://example.invalid/hook', other: 42 });
  assert.deepEqual(store.dsToolsModulePrefsV2, { tribeStats: false, autoScavenge: true, twForgeAutoSender: false });
  const next = await boot(t, 'screen=info_ally', { store });
  assert.ok(!next.files.includes('modules/tribeStats.js'));
});

test('bad manifest still leaves one settings link with the village from the menu', async t => {
  const { d, files, run, clock } = await boot(t, 'screen=place', {
    html: '<table><tr id="menu_row"><td><a href="?village=73&screen=overview_villages"></a></td></tr></table>',
    respond(req) { req.onload({ responseText: '{' }); },
  });
  run('main.user.js');
  await clock.tickAsync(10);
  assert.deepEqual(files, []);
  const links = d.querySelectorAll('td[data-ds-tools] a');
  assert.equal(links.length, 1);
  assert.equal(new URL(links[0].href).searchParams.get('village'), '73');
  assert.equal(new URL(links[0].href).searchParams.get('screen'), 'dstools');
});

test('bounded parallel loads deduplicate URLs and recover from timeouts and failed requests', async t => {
  const jobs = Array.from({ length: 8 }, (_, i) => manifests.prod.baseUrl + '/' + i + '.js');
  const manifest = { modules: { global: [...jobs, jobs[0]] } };
  const attempts = {};
  let active = 0;
  let peak = 0;
  const { w, errors } = await boot(t, 'screen=overview', {
    setup({ w }) { w.done = []; },
    respond(req, file, { w }) {
      if (file.startsWith('config/')) return req.onload({ responseText: JSON.stringify(manifest) });
      attempts[file] = (attempts[file] ?? 0) + 1;
      peak = Math.max(peak, ++active);
      w.setTimeout(() => {
        active--;
        if (file === '1.js' && attempts[file] === 1) return req.ontimeout();
        if (file === '3.js') return req.onerror(new Error('offline'));
        if (file === '5.js') return req.onload({ responseText: 'throw Error("broken module")' });
        req.onload({ responseText: 'window.done.push(' + JSON.stringify(file) + ')' });
      }, 5);
    },
  });
  assert.equal(active, 0);
  assert.equal(peak, 4);
  assert.equal(attempts['1.js'], 2);
  assert.equal(attempts['3.js'], 2);
  assert.equal(attempts['0.js'], 1);
  assert.deepEqual(w.done.sort(), ['0.js', '1.js', '2.js', '4.js', '6.js', '7.js']);
  assert.equal(errors.length, 2);
  const logged = errors.splice(0).join('\n');
  assert.match(logged, /3\.js/);
  assert.match(logged, /broken module/);
});
