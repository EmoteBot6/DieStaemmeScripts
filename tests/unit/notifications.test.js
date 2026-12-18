const test = require('node:test');
const assert = require('node:assert/strict');
const { game } = require('../helpers/game');

const key = 'dsTools.notification.lastSeenId';
const notification = 'modules/notification.js';

for (const action of ['OK', 'close', 'remove', 'hide', 'fallback']) {
  test('announcement dismissed via ' + action + ' stays dismissed in a different world', async t => {
    const store = { [key]: 'previous-announcement' };
    const { w, d, clock, run } = game(t, 'screen=overview', '', store);
    let writes = 0;
    w.GM.setValue = async (name, value) => {
      writes++;
      store[name] = value;
    };
    let box;
    if (action !== 'fallback') {
      w.Dialog = {
        show(name, html) {
          box = d.createElement('div');
          box.id = 'popup_box_' + name;
          box.innerHTML = html + '<a class="popup_box_close">X</a>';
          d.body.append(box);
          box.querySelector('.popup_box_close').onclick = () => { box.style.display = 'none'; };
        },
      };
    }
    run(notification);
    await clock.tickAsync(1);
    assert.equal(writes, 0);
    assert.equal(d.querySelectorAll('#ds_notif_ok').length, 1);
    if (action === 'close') box.querySelector('.popup_box_close').click();
    else if (action === 'remove') box.remove();
    else if (action === 'hide') box.style.display = 'none';
    else d.querySelector('#ds_notif_ok').click();

    if (action === 'OK') assert.ok(w.localStorage.getItem(key));
    await clock.tickAsync(1);
    assert.equal(writes, 1);
    assert.ok(store[key]);
    assert.notEqual(store[key], 'previous-announcement');
    assert.equal(w.localStorage.getItem(key), store[key]);
    const next = game(t, 'https://de262.die-staemme.de/game.php?screen=report', '', store);
    next.run(notification);
    await next.clock.tickAsync(1);
    assert.equal(next.d.querySelector('#ds_notif_ok'), null);
  });
}

const incoming = '<div id="topdisplay"><a href="?screen=info_player">Player</a></div>' +
  '<span id="incomings_amount">3</span>';

test('reminder stays silent without a webhook', async t => {
  const { w, run, clock } = game(t, 'screen=overview', incoming);
  w.DS_USER_SETTINGS = { incWebhookURL: '  ' };
  run('modules/incReminder.js');
  await clock.tickAsync(30_000);
  assert.equal(w.localStorage.getItem('ds_inc_sent_values'), null);
});

test('reminder waits for settings, ignores invalid counts and sends each positive count once', async t => {
  const { w, d, run, clock } = game(t, 'screen=overview', incoming);
  const calls = [];
  w.fetch = async (url, opts) => calls.push({ url, method: opts.method, ...JSON.parse(opts.body) });
  run('modules/incReminder.js');
  run('modules/incReminder.js');
  await clock.tickAsync(500);
  w.DS_USER_SETTINGS = { incWebhookURL: ' https://example.invalid/webhook ' };
  w.localStorage.ds_inc_sent_values = '[2]';
  for (const value of ['?', '0', '2', '3', '3', '4', '3']) {
    d.querySelector('#incomings_amount').textContent = value;
    await clock.tickAsync(10_100);
  }
  assert.equal(calls.length, 2);
  for (const [i, call] of calls.entries()) {
    assert.equal(call.method, 'POST');
    assert.equal(call.url, 'https://example.invalid/webhook');
    assert.match(call.content, /Player.*de123/);
    assert.ok(call.content.includes('**' + (i + 3) + '**'));
  }
  assert.deepEqual(JSON.parse(w.localStorage.ds_inc_sent_values), [2, 3, 4]);
});
