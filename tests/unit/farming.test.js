const test = require('node:test');
const assert = require('node:assert/strict');
const { game } = require('../helpers/game');

async function assistant(t) {
  const rows = ['3,5', '9', '?', '-', '3'].map((value, i) => `
    <tr id="village_${i}">
      <td>${i === 2 ? '503|504' : 'unknown'}</td>
      <td>${value}</td>
      <td><a class="farm_icon_a${i === 2 ? ' farm_icon_disabled' : ''}"></a>
          <a class="farm_icon_b"></a></td>
    </tr>`);
  const ctx = game(t, 'screen=am_farm', `
    <table id="plunder_list">
      <tr><th>Village</th><th><img data-title="Entfernung"></th></tr>
      ${rows.join('')}
    </table>`);
  const { w, d, run, clock } = ctx;
  Object.assign(w.localStorage, { amfarm_delay: '75', amfarm_reload: '100', amfarm_maxDist: '5' });
  const clicks = [];
  d.body.addEventListener('click', e => {
    if (e.target.matches('a')) clicks.push([e.target.closest('tr').id, e.target.className]);
  });
  run('modules/farmAssistantAuto.js');
  await clock.tickAsync(1);
  const inputs = d.querySelectorAll('input[type=number]');
  function change(index, value) {
    inputs[index].value = value;
    inputs[index].dispatchEvent(new w.Event('change'));
  }
  return { ...ctx, inputs, clicks, change, toggle: d.querySelector('button') };
}

test('Farm Assistant migrates legacy delay and filters distance using decimal commas and coordinates', async t => {
  const { inputs, clicks, clock, toggle, change } = await assistant(t);
  assert.equal(inputs[0].value, '75');
  assert.equal(inputs[1].value, '');
  assert.equal(inputs[2].value, '100');
  change(1, 50);
  assert.equal(inputs[1].value, '');
  toggle.click();
  await clock.tickAsync(76);
  assert.deepEqual(clicks, [['village_0', 'farm_icon_a'], ['village_2', 'farm_icon_b']]);
  toggle.click();
  await clock.tickAsync(200);
  assert.equal(clicks.length, 2);
  toggle.click();
  await clock.tickAsync(151);
  assert.equal(clicks.length, 5);
  assert.equal(clicks.at(-1)[0], 'village_4');
});

for (const [first, other] of [['a', 'b'], ['b', 'a']]) {
  test('Farm Assistant falls back from ' + first + ' to ' + other + ' on disabled controls', async t => {
    const { w, d, toggle, clicks, clock, change } = await assistant(t);
    change(4, 0);
    const select = d.querySelector('select');
    select.value = first;
    select.dispatchEvent(new w.Event('change'));
    d.querySelector('#village_0 .farm_icon_' + first).setAttribute('disabled', '');
    d.querySelector('#village_1 .farm_icon_' + first).classList.add('disabled');
    toggle.click();
    await clock.tickAsync(76);
    assert.deepEqual(clicks, [['village_0', 'farm_icon_' + other], ['village_1', 'farm_icon_' + other]]);
  });

  test('Farm Assistant retries ' + other + ' once on the same row after ' + first + ' lacks troops', async t => {
    const { w, d, clicks, clock, toggle, change } = await assistant(t);
    change(4, 0);
    const select = d.querySelector('select');
    select.value = first;
    select.dispatchEvent(new w.Event('change'));
    toggle.click();
    await clock.tickAsync(20);
    d.body.insertAdjacentHTML('beforeend', '<div class="error_box">Nicht genügend Einheiten vorhanden</div>');
    await clock.tickAsync(56);
    assert.deepEqual(clicks, [['village_0', 'farm_icon_' + first], ['village_0', 'farm_icon_' + other]]);
    d.querySelector('.error_box').remove();
    await clock.tickAsync(75);
    assert.deepEqual(clicks[2], ['village_1', 'farm_icon_' + other]);
    assert.equal(w.localStorage.amfarm_button, first);
  });
}

test('Farm Assistant stops on missing troops with fallback off and honours protection after restart', async t => {
  const { w, d, clicks, clock, toggle, change } = await assistant(t);
  d.querySelector('input[type=checkbox]').click();
  assert.equal(w.localStorage.amfarm_fallback, 'false');
  change(1, 100);
  change(4, 0);
  toggle.click();
  d.body.insertAdjacentHTML('beforeend', '<div class="popup_box_content">Nicht genügend Einheiten vorhanden</div>');
  await clock.tickAsync(200);
  assert.equal(clicks.length, 1);
  toggle.click();
  d.querySelector('.popup_box_content').hidden = true;
  toggle.click();
  await clock.tickAsync(102);
  assert.equal(clicks.length, 3);
  toggle.click();
  w.block = true;
  toggle.click();
  await clock.tickAsync(400);
  assert.equal(clicks.length, 3);
});

test('Baba Farmer ignores stale replies, avoids overlapping requests and cancels late clicks', async t => {
  const { w, d, run, clock } = game(t, 'screen=place', `
    <div id="menu_row2"><b>(500|500)</b></div>
    <input name="x"><input name="y">
    <div class="village-info">Besitzer: Barbaren</div>
    <button id="target_attack">test</button>`);
  const requests = [];
  w.GM_xmlhttpRequest = req => requests.push(req);
  let clicks = 0;
  const send = d.querySelector('#target_attack');
  send.onclick = () => clicks++;
  run('modules/babaFarmer.js');
  await clock.tickAsync(10);
  const toggle = d.querySelector('#dsu-baba-toggle');
  assert.equal(requests.length, 0);
  async function respond(index) {
    requests[index].onload({ responseText: '1,Barbar,501,502,0,45' });
    await clock.tickAsync(10);
  }
  toggle.click();
  await clock.tickAsync(800);
  assert.equal(requests.length, 1);
  toggle.click();
  toggle.click();
  assert.equal(requests.length, 2);
  await respond(0);
  assert.equal(clicks, 0);
  assert.equal(d.querySelector('input[name=x]').value, '');
  w.block = true;
  await respond(1);
  await clock.tickAsync(400);
  assert.equal(clicks, 0);
  assert.equal(requests.length, 2);
  w.block = false;
  await clock.tickAsync(200);
  await respond(2);
  assert.equal(clicks, 1);
  assert.equal(d.querySelector('input[name=x]').value, '501');
  assert.equal(d.querySelector('input[name=y]').value, '502');
  send.remove();
  await clock.tickAsync(250);
  await respond(3);
  toggle.click();
  d.body.append(send);
  await clock.tickAsync(300);
  assert.equal(clicks, 1);
  assert.equal(requests.length, 4);
});
