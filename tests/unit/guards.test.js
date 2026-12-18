const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('../helpers/loader');

function protection(w, active) {
  const key = 'ds_tools_bot_active';
  w.localStorage.setItem(key, JSON.stringify(active));
  w.dispatchEvent(new w.StorageEvent('storage', { key }));
}

test('initial protection defers the entire bootstrap and clearing it resumes exactly once', async t => {
  const { d, w, clock, requests, files } = await boot(t, 'screen=overview', {
    html: '<div id="content_value"><div class="captcha"></div></div>',
  });
  assert.equal(requests.length, 0);
  assert.equal(w.DS_BotGuard.isActive(), true);
  d.querySelector('.captcha').remove();
  await clock.tickAsync(150);
  assert.equal(w.DS_BotGuard.isActive(), false);
  assert.equal(files.length, 3);
  protection(w, true);
  protection(w, false);
  await clock.tickAsync(20);
  assert.equal(requests.length, 4);
});

test('cross-tab pause skips pending actions and cancelled timers stay cancelled on resume', async t => {
  const { w, clock, d } = await boot(t, 'screen=overview');
  let cancelled = 0;
  let live = 0;
  let actions = 0;
  const guards = w.DSGuards;
  const stop = guards.gateInterval(() => cancelled++, 20, { requireVisible: true });
  guards.gateInterval(() => live++, 20);
  await clock.tickAsync(45);
  stop();
  const cancel = guards.gateTimeout(() => actions++, 100);
  cancel();
  guards.gateTimeout(() => actions++, 10);
  protection(w, true);
  assert.equal(guards.guardAction(() => actions++), false);
  await clock.tickAsync(50);
  assert.deepEqual([cancelled, live, actions], [2, 2, 0]);
  protection(w, false);
  d.dispatchEvent(new w.Event('visibilitychange'));
  await clock.tickAsync(55);
  assert.deepEqual([cancelled, live, actions], [2, 4, 0]);
  assert.equal(guards.guardAction(() => actions++), true);
  assert.equal(actions, 1);
});

test('only visibility-dependent intervals pause when the tab is hidden', async t => {
  const { w, clock, d } = await boot(t, 'screen=overview');
  const ticks = [0, 0];
  w.DSGuards.gateInterval(() => ticks[0]++, 20, { requireVisible: true });
  w.DSGuards.gateInterval(() => ticks[1]++, 20);
  function hide(hidden) {
    Object.defineProperty(d, 'hidden', { value: hidden, configurable: true });
    d.dispatchEvent(new w.Event('visibilitychange'));
  }
  hide(true);
  await clock.tickAsync(45);
  assert.deepEqual(ticks, [0, 2]);
  hide(false);
  await clock.tickAsync(45);
  assert.deepEqual(ticks, [2, 4]);
});

test('protection appearing during a download prevents the returned code from running', async t => {
  const { w, files } = await boot(t, 'screen=overview', {
    respond(req, file, { w }) {
      if (file.startsWith('config/')) {
        const url = new URL('late.js', req.url.replace(/config\/.*/, '')).href;
        return req.onload({ responseText: JSON.stringify({ modules: { global: [url] } }) });
      }
      protection(w, true);
      req.onload({ responseText: 'window.ran = true' });
    },
  });
  assert.deepEqual(files, ['late.js']);
  assert.equal(w.ran, undefined);
});
