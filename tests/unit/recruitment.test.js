const test = require('node:test');
const assert = require('node:assert/strict');
const { game } = require('../helpers/game');

const key = 'dsTools.recruit.de123.123';
const forms = `
  <form>
    <input type="text" name="units[201][spear]" value="20">
    <input name="units[202][axe]" value="7">
    <input name="filter" value="10">
    <input type="hidden" name="h" value="11">
    <input name="units[203][spear]" value="42" readonly>
    <input name="units[204][axe]" value="51" disabled>
    <input type="button" value="Truppen einfügen">
    <input type="submit" value="Rekrutieren">
  </form>
  <form><input name="spear[404]"><input type="submit" value="Rekrutieren"></form>`;

async function recruit(t) {
  const { w, d, clock, run } = game(t, 'screen=train&mode=mass', forms);
  const storage = w.localStorage;
  storage.recruitingEnabled = 'false';
  const actions = [];
  for (const [i, form] of Array.from(d.forms).entries()) {
    form.onsubmit = e => {
      e.preventDefault();
      actions.push('submit ' + i);
    };
  }
  d.querySelector('input[type=button]').onclick = () => actions.push('fill');
  run('modules/autoRecruit.js');
  await clock.tickAsync(1);
  const [toggle, save, clear] = d.querySelectorAll('#dsu-auto-recruit button');
  const fields = d.forms[0].elements;
  return { w, fields, first: fields[0], clock, storage, actions, toggle, save, clear };
}

test('recruitment restores presets, protects unrelated fields and cancels a pending submission', async t => {
  const { toggle, save, first, fields, clock, actions, storage } = await recruit(t);
  save.click();
  assert.deepEqual(JSON.parse(storage[key]), { '201.spear': 20, '202.axe': 7 });
  first.value = '';
  toggle.click();
  await clock.tickAsync(301);
  assert.equal(first.value, '20');
  assert.equal(save.disabled, true);
  toggle.click();
  await clock.tickAsync(600);
  assert.deepEqual(actions, []);
  toggle.click();
  await clock.tickAsync(810);
  assert.deepEqual(actions, ['submit 0']);
  assert.deepEqual(Array.from(fields).slice(2, 6).map(el => el.value), ['10', '11', '42', '51']);
});

test('missing preset villages never trigger a fallback until the preset is cleared', async t => {
  const { toggle, clear, clock, storage, actions } = await recruit(t);
  storage[key] = '{"55.spear":22}';
  toggle.click();
  await clock.tickAsync(1000);
  assert.deepEqual(actions, []);
  toggle.click();
  clear.click();
  toggle.click();
  await clock.tickAsync(1240);
  assert.deepEqual(actions, ['fill', 'submit 0', 'submit 1']);
});

test('invalid troop amounts cannot corrupt the last saved recruitment preset', async t => {
  const { w, save, first, storage } = await recruit(t);
  save.click();
  const previous = storage[key];
  for (const value of ['-2', '1.2', '9007199254740992', 'x']) {
    w.lastAlert = null;
    first.value = value;
    save.click();
    assert.ok(w.lastAlert, value);
    assert.equal(storage[key], previous);
  }
});
