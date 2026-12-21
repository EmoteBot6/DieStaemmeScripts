const test = require('node:test');
const assert = require('node:assert/strict');
const { game, read } = require('../helpers/game');

const rally = 'screen=place&village=2&target=7';
const form = [
  '<form>',
  '<input class="unitsInput" id="unit_input_axe" name="axe" data-all-count="20" value="4">',
  '<input class="unitsInput" id="unit_input_ram" name="ram" data-all-count="10">',
  '<input class="unitsInput" id="unit_input_light" name="light" data-all-count="100">',
  '<button type="button" id="target_attack">Attack</button>',
  '<button type="button" id="target_support">Support</button>',
  '</form>',
].join('');

for (const [commandType, button] of [
  ['Angriff', 'target_attack'],
  ['Schnelle Unterstützung', 'target_support'],
  ['Support', 'target_support'],
]) {
  test('planner forwards ' + commandType + ' exactly once with the right units, reserves and token', async t => {
    const { d, clock, store, run } = game(t, rally + '&autotoken=plan-1', form);
    const createdAt = clock.now;
    store.pending_command_type = { createdAt, commandType };
    store.pending_units = { createdAt, village: 2, target: '7', units: { axe: 32, ram: 9999, light: 9999 } };
    store.dsu_auto_sender_withhold = { ram: 2, light: 125 };
    const clicks = [];
    d.forms[0].addEventListener('click', e => clicks.push(e.target.id));
    run('modules/autoSender.js');
    await clock.tickAsync(400);
    assert.deepEqual(clicks, []);
    await clock.tickAsync(1800);
    run('modules/autoSender.js');
    await clock.tickAsync(1500);
    assert.deepEqual(clicks, [button]);
    assert.deepEqual(Array.from(d.querySelectorAll('.unitsInput'), el => el.value), ['20', '8', '0']);
    assert.equal(store.pending_units, null);
    assert.equal(d.querySelectorAll('input[name=auto]').length, 1);
    assert.equal(d.forms[0].elements.auto.value, '1');
    assert.equal(d.forms[0].elements.autotoken.value, 'plan-1');
  });
}

for (const state of ['manual visit', 'other village', 'other target', 'expired']) {
  test('sender preserves unclaimed unit data for ' + state, async t => {
    const query = state === 'manual visit' ? rally : rally + '&auto=1';
    const { d, clock, store, run } = game(t, query, form);
    const payload = {
      createdAt: clock.now - (state === 'expired' ? 601_000 : 0),
      village: state === 'other village' ? 5 : 2,
      target: state === 'other target' ? 4 : 7,
      units: { axe: 12 },
    };
    store.pending_units = payload;
    let clicks = 0;
    d.forms[0].onclick = () => clicks++;
    run('modules/autoSender.js');
    await clock.tickAsync(2500);
    assert.equal(d.forms[0].elements.axe.value, '4');
    assert.deepEqual(store.pending_units, payload);
    if (state === 'manual visit') assert.equal(clicks, 0);
  });
}

const confirmation = [
  '<div id="content_value"><form action="?action=command">',
  '<table id="place_confirm_units"><tr><td>Dauer:</td><td>0:00:10</td></tr></table>',
  '<button id="troop_confirm_submit" type="button">Send</button></form></div>',
  '<div class="village_anchor"><a href="?screen=overview">Village</a></div>',
].join('');

async function confirmPage(t, { token = '', seconds = false, offset = 0, pending, slowControls = false, lateDialog = false } = {}) {
  const ctx = game(t, lateDialog ? 'screen=map' : rally + token, lateDialog ? '' : confirmation);
  const { w, d, $, clock, run, store } = ctx;
  const start = clock.now;
  w.Timing = { getCurrentServerTime: () => (w.Date.now() + offset) / (seconds ? 1000 : 1) };
  $.get = (url, callback) => callback('<div></div>');
  const assets = [];
  w.GM_xmlhttpRequest = req => {
    const file = req.url.match(/\/(ui\/(?:toggleButton\.(?:html|css)|datePicker\.css))\?_cb=\d+$/)?.[1];
    assert.ok(file, req.url);
    assets.push(file);
    req.onload({ status: 200, responseText: read(file) });
  };
  if (pending) store.pending_arrival = pending(start);
  const clicks = [];
  const warnings = [];
  w.console.warn = message => warnings.push(message);
  if (slowControls) {
    await clock.tickAsync(5);
    run('modules/confirmEnhancer.js');
    await clock.tickAsync(75);
  }
  run('ui/toggleButton.js');
  run('ui/datePicker.js');
  if (!slowControls) run('modules/confirmEnhancer.js');
  if (lateDialog) {
    await clock.tickAsync(4000);
    assert.deepEqual(warnings, []);
    assert.deepEqual(assets, []);
    d.body.innerHTML = '<div id="popup" hidden>' + confirmation + '</div>';
    await clock.tickAsync(20);
    assert.deepEqual(assets, []);
    d.querySelector('#popup').hidden = false;
  }
  d.querySelector('#troop_confirm_submit').onclick = () => clicks.push(clock.now - start);
  await clock.tickAsync(slowControls ? 100 : 10);
  const toggle = d.querySelector('#autoSendToggle');
  assert.ok(toggle);
  // Drive the real picker, change handlers, countdown and confirmation UI.
  function schedule(afterMs) {
    const arrival = new Date(start + offset + afterMs + 10_000);
    const time = [arrival.getHours(), arrival.getMinutes(), arrival.getSeconds()];
    d.querySelector('#dsTime').value = time.map(n => String(n).padStart(2, '0')).join(':');
    d.querySelector('.ds-dp .apply').click();
    assert.ok(d.querySelector('#sendCountdown'));
  }
  return { ...ctx, clicks, toggle, schedule, assets };
}

test('a late map confirmation loads its styles once across dialog reopens', async t => {
  const { d, clock, assets } = await confirmPage(t, { lateDialog: true });
  d.querySelector('#popup').remove();
  await clock.tickAsync(10);
  d.body.insertAdjacentHTML('beforeend', confirmation);
  await clock.tickAsync(10);
  assert.ok(d.querySelector('#autoSendToggle'));
  assert.deepEqual(assets.filter(file => file.endsWith('.css')).sort(), ['ui/datePicker.css', 'ui/toggleButton.css']);
  assert.equal(d.querySelectorAll('head style').length, 2);
  assert.equal(d.querySelector('link[rel="stylesheet"]'), null);
});

test('confirmation mounts both controls even if they arrive after the dialog', async t => {
  const { d } = await confirmPage(t, { slowControls: true });
  assert.equal(d.querySelectorAll('#ds-date-picker .ds-dp').length, 1);
  assert.equal(d.querySelectorAll('#autoSendToggle').length, 1);
});

for (const state of ['seconds', 'milliseconds', 'cancel', 'blocked', 'late', 'manual', 'hidden', 'disabled', 'replaced']) {
  test('confirmation handles rescheduling and ' + state, async t => {
    const { d, w, clicks, toggle, clock, schedule } = await confirmPage(t, {
      offset: 5000, seconds: state === 'seconds',
    });
    const submit = d.querySelector('#troop_confirm_submit');
    toggle.click();
    schedule(1000);
    schedule(2000);
    await clock.tickAsync(1800);
    assert.deepEqual(clicks, []);
    if (state === 'manual') submit.click();
    if (state === 'late') clock.setSystemTime(clock.now + 4000);
    await clock.tickAsync(350);
    if (state === 'cancel') toggle.click();
    if (state === 'blocked') w.block = true;
    if (state === 'hidden') submit.hidden = true;
    if (state === 'disabled') submit.disabled = true;
    if (state === 'replaced') {
      const replacement = submit.cloneNode(true);
      replacement.onclick = () => clicks.push('replacement');
      submit.replaceWith(replacement);
    }
    await clock.tickAsync(3000);
    const expected = { seconds: [2500], milliseconds: [2500], manual: [1810] };
    assert.deepEqual(clicks, expected[state] ?? []);
  });
}

function arrival(start) {
  const date = new Date(start + 14_000);
  return {
    village: '2', createdAt: start,
    arrivalParts: {
      day: date.getDate(), month: date.getMonth() + 1, year: date.getFullYear(),
      hour: date.getHours(), minute: date.getMinutes(), second: date.getSeconds(),
    },
  };
}

test('confirmation consumes the planner arrival once and sends the matching close signal', async t => {
  const { store, clock, clicks, toggle } = await confirmPage(t, { token: '&autotoken=plan7', pending: arrival });
  assert.equal(store.pending_arrival, null);
  assert.equal(toggle.getAttribute('aria-pressed'), 'true');
  await clock.tickAsync(3900);
  assert.deepEqual(clicks, []);
  assert.equal(store.auto_close_signal, undefined);
  await clock.tickAsync(1000);
  assert.deepEqual(clicks, [4500]);
  assert.equal(store.auto_close_signal.status, 'sent');
  assert.equal(store.auto_close_signal.token, 'plan7');
});

for (const expired of [true, false]) {
  test('confirmation ignores ' + (expired ? 'expired arrivals' : 'another village’s arrival'), async t => {
    const { store, clock, clicks, d } = await confirmPage(t, {
      token: '&autotoken=plan7',
      pending: start => expired ? arrival(start - 601_000) : { ...arrival(start), village: '3' },
    });
    await clock.tickAsync(6000);
    assert.deepEqual(clicks, []);
    assert.equal(d.querySelector('#sendCountdown'), null);
    if (expired) assert.equal(store.pending_arrival, null);
    else assert.equal(store.pending_arrival.village, '3');
  });
}
