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

// Fixed examples complement the invariants below. Routing every mode to
// the same algorithm would otherwise still conserve troops.
for (const [mode, expected] of [
  ['sameDuration', [56, 22, 12, 10]],
  ['optimized', [10, 30, 30, 30]],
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
