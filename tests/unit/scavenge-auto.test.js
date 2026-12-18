const test = require('node:test');
const assert = require('node:assert/strict');
const { game } = require('../helpers/game');
const { singleScreen } = require('../helpers/scavenge');

const single = 'modules/scavenger.auto.js';
const mass = 'modules/massScavenge/autoRunner.js';
const singleKey = 'dsu_scavenger_auto_enabled';
const massKey = 'DSMassScavengerAutoEnabled';

function singleRunner(t) {
  const ctx = game(t, 'screen=place&mode=scavenge', singleScreen);
  const { w, d, clock } = ctx;
  const start = clock.now;
  const sends = [];
  const fills = [];
  w.DSScavenger = {
    isReady: () => true,
    computeAndFillNext() {
      fills.push(clock.now - start);
      return fills.length === 1 ? 0 : -1;
    },
  };
  d.querySelector('.options-container').addEventListener('click', e => {
    sends.push([clock.now - start, e.target.id]);
  });
  return { ...ctx, sends, fills };
}

test('single auto starts after 1.5 s, queues visible free buttons bottom up and spaces clicks by 1 s', async t => {
  const { d, w, run, sends, fills, clock } = singleRunner(t);
  run(single);
  await clock.tickAsync(1499);
  assert.deepEqual(fills, []);
  await clock.tickAsync(1001);
  assert.deepEqual(fills, [1500]);
  assert.deepEqual(sends, [[2500, 'free3']]);

  // Existing behavior: turning off prevents new plans, but the current
  // single-village batch already queued its remaining clicks.
  d.querySelector('#dsu-auto-toggle button').click();
  assert.equal(w.localStorage[singleKey], 'false');
  await clock.tickAsync(40_000);
  assert.deepEqual(sends, [[2500, 'free3'], [3500, 'free2'], [4500, 'free1']]);
  assert.deepEqual(fills, [1500]);
});

test('single auto checks visibility at send time, guards each click and never clicks premium', async t => {
  const { d, w, run, sends, clock } = singleRunner(t);
  run(single);
  await clock.tickAsync(2000);
  d.querySelector('#free3').hidden = true;
  await clock.tickAsync(500);
  w.block = true;
  await clock.tickAsync(4000);
  assert.deepEqual(sends, [[2500, 'free2']]);
});

for (const state of ['off', 'guards missing', 'calculator not ready', 'no slots']) {
  test('single auto stays idle with ' + state, async t => {
    const { w, run, clock, sends } = singleRunner(t);
    if (state === 'off') w.localStorage[singleKey] = 'false';
    if (state === 'guards missing') delete w.DSGuards;
    if (state === 'calculator not ready') w.DSScavenger.isReady = () => false;
    if (state === 'no slots') w.DSScavenger.computeAndFillNext = () => -1;
    run(single);
    await clock.tickAsync(35_000);
    assert.deepEqual(sends, []);
  });
}

function massRunner(t, enabled, { ready = true, slots = 2, returns = [] } = {}) {
  const ctx = game(t, 'screen=place&mode=scavenge_mass',
    '<div id="scavenge_mass_screen"><div class="buttons-container"><button class="btn-send"></button></div></div>');
  const { d, w, run, clock } = ctx;
  const start = clock.now;
  const sends = [];
  const plans = [];
  if (enabled !== undefined) w.localStorage[massKey] = String(enabled);
  w.DSMassScavenger = { isReady: () => ready };
  const options = returns.map(offset => ({ scavenging_squad: { return_time: start / 1000 + offset } }));
  w.DSTools = { massScavenge: {
    logic: { planNextSlot() {
      plans.push(clock.now - start);
      return plans.length <= slots ? 0 : -1;
    } },
    massConfig: { parseMassConfig: () => ({ villages: [{ options }] }) },
  } };
  d.querySelector('.btn-send').onclick = () => sends.push(clock.now - start);
  run(mass);
  return { ...ctx, sends, plans, runner: w.DSTools.massScavenge.autoRunner };
}

test('mass reload logs show countdown and local clock time for return and fallback', async t => {
  for (const [returns, countdown, delay] of [[[3721], '01:02:03', 3722500], [[], '00:10:00', 600000]]) {
    const { w, clock } = massRunner(t, true, { returns });
    const logs = [];
    w.console.log = (...args) => logs.push(args.join(' '));
    await clock.tickAsync(900);
    const time = new Date(clock.now + delay).toTimeString().slice(0, 8);
    assert.ok(logs.some(line => line.includes(`Reload geplant in ~${countdown} um ${time} Uhr`)));
  }
});

test('saved mass auto runs a single batch, waits after exhaustion and resets status on stop', async t => {
  const { w, d, plans, sends, runner, clock } = massRunner(t, true);
  await clock.tickAsync(5);
  const status = d.querySelector('#ds-mass-scav-auto-status');
  assert.equal(status.textContent, 'bereit');
  await clock.tickAsync(1000);
  assert.equal(status.textContent, 'sendet…');
  await clock.tickAsync(18_000);
  assert.deepEqual(plans, [900, 2400, 3900]);
  assert.deepEqual(sends, [900, 2400]);
  assert.equal(status.textContent, 'wartet auf Reload');
  d.querySelector('#ds-mass-scav-auto-box button').click();
  assert.equal(w.localStorage[massKey], 'false');
  assert.equal(runner.isAutoEnabled(), false);
  assert.equal(status.hidden, true);
});

test('mass auto defaults off and a manual run can be stopped without persisting auto', async t => {
  const { w, runner, clock, sends } = massRunner(t);
  await clock.tickAsync(9000);
  assert.equal(runner.isAutoEnabled(), false);
  assert.deepEqual(sends, []);
  runner.start();
  runner.start();
  assert.ok(runner.isActive());
  runner.toggle();
  await clock.tickAsync(9000);
  assert.deepEqual(sends, [9000]);
  assert.equal(runner.isActive(), false);
  assert.equal(w.localStorage.getItem(massKey), null);
});

test('mass auto waits for the widget and stops the next send when switched off mid-batch', async t => {
  const { w, d, clock, sends } = massRunner(t, true, { ready: false });
  await clock.tickAsync(1000);
  assert.deepEqual(sends, []);
  w.DSMassScavenger.isReady = () => true;
  await clock.tickAsync(1200);
  d.querySelector('#ds-mass-scav-auto-box button').click();
  await clock.tickAsync(10_000);
  assert.deepEqual(sends, [2100]);
});

test('mass auto ignores disabled send buttons', async t => {
  const { d, plans, sends, clock } = massRunner(t, true);
  d.querySelector('.btn-send').disabled = true;
  await clock.tickAsync(5000);
  assert.equal(plans.length, 1);
  assert.deepEqual(sends, []);
});

test('a returning squad does not reload the page mid-plan', async t => {
  const { sends, clock, navigations } = massRunner(t, true, { slots: 3, returns: [1] });
  await clock.tickAsync(4000);
  assert.deepEqual(sends, [900, 2400, 3900]);
  assert.equal(navigations.length, 0);
  await clock.tickAsync(3000);
  assert.equal(navigations.length, 1);
});

for (const stop of [false, true]) {
  test('mass reload uses the earliest returning squad, stop before reload = ' + stop, async t => {
    const { d, clock, navigations } = massRunner(t, true, { slots: 0, returns: [20, 3, 10] });
    await clock.tickAsync(5399);
    assert.equal(navigations.length, 0);
    if (stop) d.querySelector('#ds-mass-scav-auto-box button').click();
    await clock.tickAsync(1000);
    assert.equal(navigations.length, stop ? 0 : 1);
  });
}
