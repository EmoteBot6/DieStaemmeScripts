const test = require('node:test');
const assert = require('node:assert/strict');
const { game } = require('../helpers/game');
const { boot } = require('../helpers/loader');
const { only } = require('../helpers/manifest');
const { massScreen, singleScreen } = require('../helpers/scavenge');

const folder = 'modules/massScavenge/';
const place = 'village=13366&screen=place';
const mass = place + '&mode=scavenge_mass';
const single = place + '&mode=scavenge';
const village = { village_id: 13366, unit_counts_home: { spear: 30, light: 0 }, options: {} };

for (const source of ['jQuery only', '$ only', 'page window', 'late page window']) {
  test('single scavenging through the loader / ' + source, async t => {
    const { d, w, clock, files } = await boot(t, single, {
      env: 'dev', execute: true, html: '<div id="content_value"><br>' + singleScreen + '</div>',
      store: { dsToolsEnv: 'dev', dsToolsModulePrefsV2: only('confirmEnhancerMap', 'calcScavenge', 'autoScavenge', 'massSupportFilter') },
      setup({ w, $ }) {
        w.ScriptAPI = { register() {} };
        w.localStorage.dsu_scavenger_auto_enabled = 'false';
        w.game_data.units = ['spear'];
        if (source !== 'jQuery only') delete w.jQuery;
        if (source !== '$ only') w.$ = {};
        if (source.endsWith('page window')) {
          w.unsafeWindow = { game_data: w.game_data, ScriptAPI: w.ScriptAPI };
          delete w.game_data;
          if (source === 'late page window') w.setTimeout(() => { w.unsafeWindow.jQuery = $; }, 150);
          else w.unsafeWindow.jQuery = $;
        }
      },
    });
    await clock.tickAsync(300);
    assert.ok(files.includes('modules/confirmEnhancer.js'));
    assert.ok(d.querySelector('#startFilter'));
    assert.equal(d.querySelectorAll('.SendScavenger').length, 1);
    assert.equal(d.querySelectorAll('#dsu-auto-toggle').length, 1);
    d.querySelector('.SendScavenger').click();
    assert.equal(d.querySelector('.unitsInput').value, '13');
    d.body.append(d.createElement('span'));
    await clock.tickAsync(100);
    assert.equal(w.DS_BotGuard.isActive(), false);
    d.body.dataset.botProtect = 'forced';
    assert.equal(w.DSScavenger.computeAndFillNext(), -1);
  });
}

test('BotGuard cancels single scavenging startup while waiting for page jQuery', async t => {
  const { w, d, $, clock, files } = await boot(t, single, {
    execute: true, html: singleScreen,
    store: { dsToolsModulePrefsV2: only('calcScavenge', 'autoScavenge') },
    setup({ w }) {
      delete w.jQuery;
      delete w.$;
    },
  });
  assert.ok(files.includes('modules/scavenger.calc.js'));
  assert.equal(w.DSScavenger, undefined);
  d.body.dataset.botProtect = 'forced';
  assert.ok(w.DS_BotGuard.isActive());
  delete d.body.dataset.botProtect;
  w.unsafeWindow = { jQuery: $ };
  await clock.tickAsync(5100);
  assert.ok(w.DS_BotGuard.isActive());
  assert.equal(w.DSScavenger, undefined);
  assert.equal(d.querySelector('#dsu-auto-toggle'), null);
});

for (const env of ['dev', 'prod']) {
  test(env + ' rally point loads only the mass toggle via GM without external script tags', async t => {
    const { d, files, clock, w } = await boot(t, place, {
      env, execute: true,
      store: { dsToolsEnv: env, dsToolsModulePrefsV2: only('calcMassScavenge') },
    });
    assert.deepEqual(files, [folder + 'massScavenger.js', folder + 'autoRunner.js']);
    assert.equal(d.querySelector('script[src]'), null);
    const button = d.querySelector('#ds-panel-container > #ds-mass-scav-auto-box button');
    assert.equal(button.textContent, 'Auto Massenraubzug: OFF');
    button.click();
    assert.equal(w.localStorage.DSMassScavengerAutoEnabled, 'true');
    assert.match(d.querySelector('#ds-mass-scav-auto-status').textContent, /nur aktiv/);
    let plans = 0;
    w.DSTools.massScavenge.logic = { planNextSlot() { plans++; } };
    await clock.tickAsync(35_000);
    assert.equal(plans, 0);
    button.click();
    assert.equal(w.localStorage.DSMassScavengerAutoEnabled, 'false');
  });

  test(env + ' mass page loads all dependencies and fills a squad without sending', async t => {
    const { d, files, w } = await boot(t, mass, {
      env, execute: true, html: massScreen([village]),
      store: { dsToolsEnv: env, dsToolsModulePrefsV2: only('calcMassScavenge') },
    });
    assert.equal(new Set(files).size, files.length);
    assert.equal(d.querySelector('script[src]'), null);
    assert.equal(d.querySelectorAll('#dsMassScavAutoEnabled').length, 1);
    assert.ok(d.querySelector('#ds-mass-mode-select'));
    assert.ok(d.querySelector('.ds-mass-village-units'));
    assert.ok(w.DSMassScavenger.isReady());
    let sends = 0;
    d.querySelector('.btn-send').onclick = () => sends++;
    assert.equal(w.DSMassScavenger.planNextSlot(), 0);
    assert.equal(d.querySelector('.unitsInput').value, '30');
    assert.ok(d.querySelector('.status-inactive').checked);
    assert.equal(sends, 0);
  });
}

for (const [mode, amount] of [['equalTime', 13], ['perHour', 59]]) {
  test(mode + ' preserves the allocation for 100 spears and three free slots', async t => {
    const { w, d, run, clock } = game(t, single, singleScreen);
    w.game_data.units = ['spear'];
    w.localStorage.dsu_scavenger_opt_mode = mode;
    run('modules/scavenger.calc.js');
    await clock.tickAsync(55);
    assert.equal(w.DSScavenger.computeAndFillNext(), 2);
    assert.equal(Number(d.querySelector('.unitsInput').value), amount);
  });

  test(mode + ' single calculator respects caps, saved exclusions, running and locked slots', async t => {
    const { w, d, run, clock } = game(t, single, singleScreen);
    w.game_data.units = ['spear'];
    Object.assign(w.localStorage, {
      dsu_scavenger_opt_mode: mode, SelectionScavenger: '[0,1,1,1]', maxScavenger: '35',
    });
    const running = d.querySelector('#free3').parentNode;
    running.insertAdjacentHTML('beforeend', '<div class="active-view"><span class="return-countdown">00:12:34</span></div>');
    let clicks = 0;
    for (const button of d.querySelectorAll('button')) button.onclick = () => clicks++;
    run('modules/scavenger.calc.js');
    await clock.tickAsync(55);
    assert.ok(w.DSScavenger.isReady());
    assert.equal(d.querySelector('.checkbox_3'), null);
    assert.equal(d.querySelector('#optPerHour').checked, mode === 'perHour');
    assert.equal(w.DSScavenger.computeAndFillNext(), 1);
    assert.equal(d.querySelector('.unitsInput').value, '35');
    d.querySelector('.checkbox_1').click();
    assert.equal(w.DSScavenger.computeAndFillNext(), -1);
    d.querySelector('.saveLocalStorage').click();
    assert.deepEqual(JSON.parse(w.localStorage.SelectionScavenger), [0, 0, 1, 0]);
    assert.equal(clicks, 0);
  });
}

function calculator(t, html = '') {
  const ctx = game(t, mass, html);
  for (const name of ['constants', 'settings', 'massConfig', 'logic']) ctx.run(folder + name + '.js');
  return { ...ctx, ...ctx.w.DSTools.massScavenge };
}

test('mass settings and planning work without page jQuery in the userscript realm', async t => {
  const { w, d } = await boot(t, mass, {
    execute: true, html: massScreen([village]),
    store: { dsToolsModulePrefsV2: only('calcMassScavenge') },
    setup({ w }) { delete w.jQuery; delete w.$; },
  });
  assert.equal(d.querySelectorAll('.ds-mass-config').length, 2);
  d.querySelector('.globalUnitMax[data-unit=spear]').value = '21';
  d.querySelector('.ds-mass-apply-all').click();
  assert.equal(d.querySelector('.villageUnitMax[data-unit=spear]').value, '21');
  assert.equal(w.DSMassScavenger.isReady(), true);
  assert.equal(w.DSMassScavenger.planNextSlot(), 0);
  assert.equal(d.querySelector('.unitsInput').value, '21');
});

test('mass autosave preserves all units on limit edits and saves only visible village changes', async t => {
  const { w, d } = await boot(t, mass, { execute: true, html: massScreen([village]), store: { dsToolsModulePrefsV2: only('calcMassScavenge') } });
  const { settings, logic } = w.DSTools.massScavenge;
  const limit = d.querySelector('.villageUnitMax[data-unit=spear]');
  limit.value = '21';
  limit.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.deepEqual([...logic.collectEnabledUnitsForVillage(13366)], ['spear', 'light']);
  assert.equal(settings.getVillageConfig(13366).max.spear, 21);
  d.querySelector('.villageUnitToggle[data-unit=light]').click();
  d.querySelector('.globalUnitToggle[data-unit=spear]').click();
  assert.deepEqual([...settings.getVillageConfig(13366).units], ['spear']);
  assert.deepEqual([...settings.loadSettings().globalTemplate.units], ['light']);
  const st = settings.loadSettings();
  st.perVillage[99] = { units: [], max: { light: 5 } };
  settings.saveSettings(st);
  d.querySelector('.ds-mass-save').click();
  assert.equal(settings.getVillageConfig(99).max.light, 5);
  d.querySelector('.ds-mass-clear').click();
  assert.deepEqual(Object.keys(settings.loadSettings().perVillage), []);
});

test('mass readiness follows native inputs across layout changes and ignores settings fields', async t => {
  const { w, d } = await boot(t, mass, { execute: true, html: massScreen([village]), store: { dsToolsModulePrefsV2: only('calcMassScavenge') } });
  const api = w.DSMassScavenger;
  const grid = d.querySelector('.candidate-squad-widget:not(.ds-mass-config)');
  grid.remove();
  assert.equal(api.isReady(), false);
  const input = grid.querySelector('input');
  input.dataset.unit = input.name;
  input.removeAttribute('name');
  d.querySelector('#scavenge_mass_screen').append(input);
  assert.equal(api.isReady(), true);
  assert.equal(api.planNextSlot(), 0);
  assert.equal(input.value, '30');
});

test('invalid saved settings recover and explicit empty lists survive legacy migration', t => {
  const { w, settings } = calculator(t);
  w.localStorage.DSMassScavengerSettings = '{';
  assert.equal(settings.loadSettings().scavengeMode, 'evenSplit');
  settings.saveSettings({
    scavengeMode: 'unknown', enabledUnits: ['spear'],
    perVillage: { 1: ['light'], 2: [], 3: { units: [], max: { spear: 22 } } },
    globalTemplate: { units: [], max: { spear: 9 } },
  });
  assert.equal(settings.loadSettings().scavengeMode, 'evenSplit');
  assert.deepEqual(structuredClone(settings.loadSettings().globalTemplate), { units: [], max: { spear: 9 } });
  assert.deepEqual([...settings.getVillageConfig('1').units], ['light']);
  assert.deepEqual([...settings.getVillageConfig(2).units], []);
  assert.deepEqual(structuredClone(settings.getVillageConfig(3)), { units: [], max: { spear: 22 } });
  assert.deepEqual([...settings.getVillageConfig(4).units], ['spear']);
});

test('config parser retries after incomplete markup and handles quotes and parentheses in village names', t => {
  const { d, massConfig } = calculator(t, '<script>new ScavengeMassScreen([</script>');
  assert.equal(massConfig.parseMassConfig(), null);
  const name = 'Dorf ") (West)"';
  d.body.insertAdjacentHTML('beforeend', massScreen([{ ...village, name }]));
  assert.equal(massConfig.parseMassConfig().villages[0].name, name);
  assert.equal(massConfig.getVillageById('13366').name, name);
  assert.equal(massConfig.getVillageById(13366).name, name);
  assert.equal(massConfig.getVillageById('unknown'), null);
});

test('active, unlocking and locked slots cannot be enabled by an inactive checkbox class', t => {
  const { d, logic } = calculator(t, massScreen([village], 4));
  const slots = d.querySelectorAll('td.option');
  for (const [i, state] of ['active', 'active', 'unlocking', 'locked'].entries()) {
    slots[i].classList.replace('option-inactive', 'option-' + state);
    slots[i].querySelector('input').disabled = true;
  }
  d.querySelector('.btn-send').disabled = true;
  assert.equal(logic.planNextSlot(), -1);
  assert.equal(d.querySelectorAll('td.option input:disabled').length, 4);
  assert.equal(d.querySelector('.status-inactive:checked'), null);
  assert.ok(d.querySelector('.btn-send').disabled);
});

test('sameDuration reads the game option factors keyed by ID before splitting', t => {
  const { d, logic, settings, massConfig } = calculator(t, massScreen([village], 2));
  massConfig.parseMassConfig().options = { 1: { loot_factor: 0.25 }, 2: { loot_factor: 0.25 } };
  settings.saveSettings({ scavengeMode: 'sameDuration' });
  assert.equal(logic.planNextSlot(), 0);
  assert.equal(d.querySelector('.unitsInput').value, '15');
});

test('a modified form or explicit block keeps Send disabled and preserves the batch for retry', t => {
  const { d, logic, settings } = calculator(t, massScreen([village]));
  settings.saveSettings({ appliedTemplate: { units: ['spear'], max: { spear: 20 } } });
  const input = d.querySelector('.unitsInput');
  const send = d.querySelector('.btn-send');
  send.outerHTML = '<a class="btn-send" disabled aria-disabled="true">Senden</a>';
  assert.equal(logic.planNextSlot(), -1);
  assert.ok(d.querySelector('.btn-send[disabled]'));
  d.querySelector('.btn-send').removeAttribute('aria-disabled');
  input.addEventListener('change', () => { input.value = '30'; }, { once: true });
  assert.equal(logic.planNextSlot(), -1);
  assert.equal(d.querySelector('.status-inactive:checked'), null);
  assert.ok(d.querySelector('.btn-send[disabled]'));
  assert.equal(logic.planNextSlot(), 0);
  assert.equal(input.value, '20');
  assert.equal(d.querySelector('.btn-send').hasAttribute('disabled'), false);
});

test('mass batches resolve refreshed rows, skip newly locked slots and never reuse a pending slot', t => {
  const { d, logic } = calculator(t, massScreen([village], 3));
  const row = d.querySelector('#scavenge_village_13366');
  assert.equal(logic.planNextSlot(), 0);
  assert.equal(row.querySelector(':checked').closest('td').dataset.id, '1');
  // Simulate a delayed update where slot 1 still looks free after a row refresh.
  const replacement = row.cloneNode(true);
  row.replaceWith(replacement);
  replacement.cells[1].classList.replace('option-inactive', 'option-locked');
  replacement.cells[1].querySelector('input').disabled = true;
  assert.equal(logic.planNextSlot(), 0);
  assert.equal(replacement.querySelector(':checked').closest('td').dataset.id, '3');
  assert.equal(d.querySelector('.unitsInput').value, '10');
  assert.equal(logic.planNextSlot(), -1);
  assert.ok(replacement.cells[1].querySelector('input').disabled);
});

test('a reduced village limit between batches only allocates the remaining allowance', t => {
  const { d, settings, logic } = calculator(t, massScreen([village], 2));
  assert.equal(logic.planNextSlot(), 0);
  assert.equal(d.querySelector('.unitsInput').value, '15');
  settings.saveSettings({ perVillage: { 13366: { max: { spear: 25 } } } });
  assert.equal(logic.planNextSlot(), 0);
  assert.equal(d.querySelector('.unitsInput').value, '10');
  assert.equal(d.querySelector(':checked').closest('td').dataset.id, '2');
  assert.equal(logic.planNextSlot(), -1);
});

test('a smaller village becomes selectable when its own template is applied', t => {
  const { d, logic } = calculator(t, massScreen([village,
    { village_id: 2, unit_counts_home: { spear: 15 } },
  ]));
  const small = d.querySelector('#scavenge_village_2 td');
  d.querySelector('.unitsInput').addEventListener('change', event => {
    const available = Number(event.target.value) <= 15;
    small.classList.toggle('option-inactive', available);
    small.classList.toggle('option-unavailable', !available);
  });
  assert.equal(logic.planNextSlot(), 0);
  assert.ok(small.classList.contains('option-unavailable'));
  assert.equal(logic.planNextSlot(), 0);
  assert.ok(small.querySelector('input').checked);
  assert.equal(d.querySelector('.unitsInput').value, '15');
});

test('a large run processes its entire finite plan without reusing stale slots', async t => {
  const villages = Array.from({ length: 52 }, (_, i) => ({
    village_id: i + 1, unit_counts_home: { spear: i + 10 },
  }));
  const { d, w, logic, run, clock } = calculator(t, massScreen(villages));
  w.DSMassScavenger = { isReady: () => true };
  run(folder + 'autoRunner.js');
  const sends = [];
  d.querySelector('.btn-send').onclick = () => {
    sends.push(Number(d.querySelector('.unitsInput').value));
  };
  w.DSTools.massScavenge.autoRunner.start();
  assert.equal(logic.remainingBatches, 51);
  await clock.tickAsync(85_000);
  assert.deepEqual(sends, villages.map(v => v.unit_counts_home.spear));
  assert.equal(w.DSTools.massScavenge.autoRunner.isActive(), false);
});

for (const mode of ['evenSplit', 'optimized', 'sameDuration']) {
  test(mode + ' enforces active squad limits across batches and per-village overrides', t => {
    const data = [1, 2, 3].map(village_id => ({
      village_id, unit_counts_home: { spear: 364, light: 17 },
      options: { 1: { scavenging_squad: { unit_counts: { spear: 194, light: '3' } } } },
    }));
    const { d, logic, settings } = calculator(t, massScreen(data, 3));
    d.querySelectorAll('td[data-id="1"]').forEach(cell => cell.classList.remove('option-inactive'));
    settings.saveSettings({
      scavengeMode: mode,
      appliedTemplate: { units: null, max: { spear: 250, light: 13 } },
      perVillage: {
        2: { units: ['spear'], max: { spear: 224 } },
        3: { units: null, max: { spear: 190, light: 3 } },
      },
    });
    const totals = { 1: [0, 0], 2: [0, 0], 3: [0, 0] };
    let batches = 0;
    while (logic.planNextSlot() === 0) {
      assert.ok(++batches <= 4);
      const amounts = Array.from(d.querySelectorAll('.unitsInput'), el => Number(el.value));
      for (const cb of d.querySelectorAll('.status-inactive:checked')) {
        const id = cb.closest('tr').id.split('_').at(-1);
        amounts.forEach((amount, i) => totals[id][i] += amount);
        cb.closest('td').classList.remove('option-inactive');
        cb.checked = false;
      }
    }
    assert.deepEqual(totals, { 1: [56, 10], 2: [30, 0], 3: [0, 0] });
  });
}

// The original calculator's first split, before any slots are consumed.
// Recalculating after each send changes the last three amounts in both weighted modes.
for (const [mode, expected] of [
  ['sameDuration', [56, 23, 11, 10]],
  ['optimized', [10, 21, 43, 26]],
  ['evenSplit', [25, 25, 25, 25]],
]) {
  test(mode + ' preserves the allocation for 100 spears across four slots', t => {
    const data = { ...village, unit_counts_home: { spear: 100 } };
    const { settings, logic, d } = calculator(t, massScreen([data], 4));
    settings.saveSettings({ scavengeMode: mode });
    const allocation = [];
    for (let i = 0; i < 4; i++) {
      assert.equal(logic.planNextSlot(), 0);
      const checkbox = d.querySelector('.status-inactive:checked');
      const cell = checkbox.closest('td');
      allocation[Number(cell.dataset.id) - 1] = Number(d.querySelector('.unitsInput').value);
      cell.classList.remove('option-inactive');
      checkbox.checked = false;
    }
    assert.deepEqual(allocation, expected);
    assert.equal(logic.planNextSlot(), -1);
  });

  test(mode + ' conserves troops, enforces minimum population and respects active units and limits', t => {
    const counts = [[9, 0], [10, 0], [0, 3], [0, 5], [22, 3], [110, 0], [4, 2], [100, 100]];
    const villages = counts.map(([spear, light], i) => ({
      village_id: i + 1, unit_counts_home: { spear, light }, options: {},
    }));
    villages[5].options[1] = { scavenging_squad: { units: { spear: 10 } } };
    const { settings, logic, d } = calculator(t, massScreen(villages, 4));
    d.querySelector('#scavenge_village_6 td').classList.remove('option-inactive');
    settings.saveSettings({
      scavengeMode: mode,
      perVillage: { 6: { max: { spear: 50 } }, 8: { units: [] } },
    });
    const used = counts.map(() => [0, 0]);
    let iterations = 0;
    let result;
    while ((result = logic.planNextSlot()) === 0) {
      assert.ok(++iterations <= villages.length * 4, 'Planner did not terminate');
      const amounts = Array.from(d.querySelectorAll('.unitsInput'), input => Number(input.value));
      assert.ok(amounts.every(amount => Number.isInteger(amount) && amount >= 0));
      assert.ok(amounts[0] + 4 * amounts[1] >= 10, 'Squad below minimum population');
      const selected = d.querySelectorAll('.status-inactive:checked');
      assert.ok(selected.length > 0);
      const seen = new Set();
      for (const checkbox of selected) {
        const index = Number(checkbox.closest('tr').id.split('_').at(-1)) - 1;
        assert.ok(!seen.has(index), 'Two squads from the same village in one batch');
        seen.add(index);
        amounts.forEach((amount, i) => used[index][i] += amount);
        // Model the game consuming a slot before planning the next batch.
        checkbox.closest('td').classList.remove('option-inactive');
        checkbox.checked = false;
      }
    }
    assert.equal(result, -1);
    assert.deepEqual(used, [[0, 0], [10, 0], [0, 3], [0, 5], [22, 3], [40, 0], [4, 2], [0, 0]]);
  });
}
