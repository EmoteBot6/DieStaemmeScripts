const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('../helpers/loader');
const { game } = require('../helpers/game');
const { only, manifests } = require('../helpers/manifest');

function protection(w, active) {
  const key = 'ds_tools_bot_active';
  w.localStorage.setItem(key, JSON.stringify(active));
  w.dispatchEvent(new w.StorageEvent('storage', { key }));
}

test('initial protection blocks bootstrap until the document is reloaded', async t => {
  const { d, w, clock, requests, files } = await boot(t, 'screen=overview', {
    html: '<div id="content_value"><div class="captcha"></div></div>',
  });
  assert.equal(requests.length, 0);
  assert.equal(w.DS_BotGuard.isActive(), true);
  d.querySelector('.captcha').remove();
  await clock.tickAsync(150);
  assert.equal(w.DS_BotGuard.isActive(), true);
  assert.equal(files.length, 0);
  assert.equal(requests.length, 0);
  assert.match(d.querySelector('#ds-botguard-banner').textContent, /neu laden/);
  assert.equal(w.localStorage.ds_tools_bot_active, 'false');
});

test('a remote stop cancels pending and recurring actions even after an all-clear', async t => {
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
  assert.deepEqual([cancelled, live, actions], [2, 2, 0]);
  assert.equal(guards.guardAction(() => actions++), false);
  assert.equal(actions, 0);
});

const quest = '<div style="position:fixed"><div class="questlog" id="questlog_new">' +
  '<div class="quest" id="new_quest" onclick="Questlines.showDialog(0, \'main-tab\')">' +
  '<div class="quest_new de">Neu</div></div></div></div>';

const webhook = 'https://example.invalid/webhook';

test('forced protection alone stops startup, advertises it to new tabs and sends one configured alert', async t => {
  const { w, d, run, clock } = game(t, 'screen=overview', quest, {
    dsToolsUserSettings: { incWebhookURL: webhook },
    dsToolsModulePrefsV2: { incReminder: true },
  });
  const calls = [];
  w.GM_xmlhttpRequest = req => calls.push(req);
  d.body.dataset.botProtect = 'forced';
  run('main.user.js');
  assert.equal(w.DS_BotGuard.isActive(), true);
  assert.equal(Object.keys(JSON.parse(w.localStorage.ds_tools_bot_active)).length, 1);
  d.body.insertAdjacentHTML('beforeend', '<table><tr><td class="bot-protection-row">' +
    '<h2>Bot-Schutz</h2><div class="captcha"></div></td></tr></table><div class="bot-protection-blur"></div>');
  await clock.tickAsync(150);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, webhook);
  assert.match(JSON.parse(calls[0].data).content, /Bot-Schutz/);
});

test('synchronous manager sends on the first scan without waiting for any async operation', async t => {
  const { w, d, run, store } = game(t, 'screen=overview', '<div class="captcha"></div>', {
    dsToolsUserSettings: { incWebhookURL: webhook },
    dsToolsModulePrefsV2: { incReminder: true },
  });
  const calls = [];
  w.GM_getValue = (key, fallback) => store[key] ?? fallback;
  w.GM.getValue = () => new Promise(() => {});
  w.GM_xmlhttpRequest = req => calls.push(req);
  run('main.user.js');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, webhook);
  assert.equal(calls[0].method, 'POST');
  calls[0].onload({ status: 403 });
  assert.match(d.getElementById('ds-botguard-banner').textContent, /nicht zugestellt/);
  assert.equal(w.DS_BotGuard.isActive(), true);
});

const legacyReminder = { [manifests.prod.baseUrl + '/modules/incReminder.js']: true };
for (const [label, prefs, legacy, url, expected] of [
  ['disabled by default', {}, {}, webhook, 0],
  ['explicitly disabled despite legacy setting', { incReminder: false }, legacyReminder, webhook, 0],
  ['enabled with no webhook', { incReminder: true }, {}, '   ', 0],
  ['legacy enabled', {}, legacyReminder, webhook, 1],
]) {
  test('forced protection still stops when Discord is ' + label, async t => {
    const { d, w, run, clock } = game(t, 'screen=overview', quest, {
      dsToolsUserSettings: { incWebhookURL: url },
      dsToolsModulePrefsV2: prefs,
      dsToolsModulePrefs: legacy,
    });
    const calls = [];
    w.GM_xmlhttpRequest = req => calls.push(req);
    d.body.dataset.botProtect = 'forced';
    run('main.user.js');
    await clock.tickAsync(10);
    assert.equal(w.DS_BotGuard.isActive(), true);
    assert.equal(calls.length, expected);
    if (expected) assert.equal(calls[0].url, webhook);
  });
}

test('a mid-click quest warning cancels the running reminder and dispatches Discord in the same turn', async t => {
  let signal;
  const { d, w, clock } = await boot(t, 'screen=overview', {
    html: quest + '<span id="incomings_amount">1</span><button>Start</button>',
    execute: true,
    store: { dsToolsModulePrefsV2: only('incReminder'), dsToolsUserSettings: { incWebhookURL: webhook } },
    setup({ w }) {
      w.fetch = (url, opts) => {
        signal = opts.signal;
        return new Promise(resolve => signal.addEventListener('abort', () => resolve()));
      };
    },
  });
  await clock.tickAsync(10100);
  assert.equal(signal.aborted, false);
  const calls = [];
  w.GM.getValue = () => new Promise(() => {});
  w.GM_xmlhttpRequest = req => calls.push({ req, aborted: signal.aborted });
  const button = d.querySelector('button');
  button.onclick = () => { d.querySelector('.quest').title = 'Bot-Schutz'; };
  let pending = 0;
  w.DSGuards.gateTimeout(() => pending++, 10);
  assert.equal(w.DSGuards.guardAction(() => button.click()), false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].aborted, true);
  assert.equal(calls[0].req.method, 'POST');
  assert.equal(calls[0].req.url, webhook);
  assert.match(JSON.parse(calls[0].req.data).content, /Bot-Schutz.*gestoppt/);
  calls[0].req.onload({ status: 204 });
  d.body.dataset.botProtect = 'forced';
  await clock.tickAsync(12000);
  assert.equal(pending, 0);
  assert.equal(calls.length, 1);
});

test('remote stop stays silent but a later local warning still sends once', async t => {
  const { d, w, clock } = await boot(t, 'screen=overview', {
    store: { dsToolsModulePrefsV2: only('incReminder'), dsToolsUserSettings: { incWebhookURL: webhook } },
  });
  const calls = [];
  w.GM_xmlhttpRequest = req => calls.push(req);
  protection(w, true);
  await clock.tickAsync(1);
  assert.equal(calls.length, 0);
  d.body.dataset.botProtect = 'forced';
  await clock.tickAsync(1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, webhook);
});

for (const [label, change] of [
  ['non-forced body flag', d => { d.body.dataset.botProtect = 'soft'; }],
  ['quest icon', d => { d.querySelector('.quest').id = 'bot_check'; }],
  ['quest tooltip', d => { d.querySelector('.quest_new').dataset.title = 'Bot-Schutz-Prüfung'; }],
  ['quest action', d => d.querySelector('.quest').setAttribute('onclick', 'BotProtect.showDialog()')],
  ['dialog text', d => { d.querySelector('[role=dialog]').firstChild.data = 'Bot protection'; }],
  ['CAPTCHA outside content', d => { d.querySelector('.captcha').hidden = false; }],
  ['protection blur', d => { d.querySelector('.quest').className = 'bot-protection-blur'; }],
]) {
  test(label + ' blocks an action before the MutationObserver callback', async t => {
    const { d, w, clock } = await boot(t, 'screen=overview', {
      html: quest + '<div role="dialog">Info</div><div class="captcha" hidden></div>',
      setup({ d }) { d.body.dataset.botProtect = 'none'; },
    });
    assert.equal(w.DS_BotGuard.isActive(), false);
    d.body.append('unrelated change');
    await clock.tickAsync(1);
    change(d);
    let clicked = false;
    assert.equal(w.DSGuards.guardAction(() => { clicked = true; }), false);
    assert.equal(clicked, false);
    assert.ok(d.getElementById('ds-botguard-banner'));
  });
}

test('an interrupted Auto-Sender never clicks, even after the icon disappears', async t => {
  const { d, w, clock } = await boot(t, 'screen=place&auto=1', {
    html: quest + '<form><button type="button" id="target_attack">Attack</button></form>',
    execute: true,
    store: { dsToolsModulePrefsV2: only('confirmEnhancerMap', 'autoSender') },
  });
  assert.equal(w.sessionStorage.ds_auto_flow, '1');
  let clicks = 0;
  d.forms[0].onclick = () => clicks++;
  d.body.append('unrelated change');
  await clock.tickAsync(1);
  d.querySelector('.quest').title = 'Bot-Schutz';
  await clock.tickAsync(1);
  assert.ok(d.getElementById('ds-botguard-banner'));
  d.querySelector('.quest').remove();
  await clock.tickAsync(5000);
  assert.equal(clicks, 0);
  assert.equal(d.querySelector('input[name=auto]'), null);
});

test('aborts in-flight modules, drops queued jobs, retries and stale callbacks', async t => {
  const pending = [];
  let aborted = 0;
  const { d, w, files, clock } = await boot(t, 'screen=overview', {
    respond(req, file) {
      if (file.startsWith('config/')) {
        const global = Array.from({ length: 7 }, (_, i) => manifests.prod.baseUrl + '/' + i + '.js');
        return req.onload({ responseText: JSON.stringify({ modules: { global } }) });
      }
      pending.push(req);
      return { abort() { aborted++; req.onabort(); } };
    },
  });
  assert.equal(pending.length, 4);
  d.body.dataset.botProtect = 'forced';
  await clock.tickAsync(1);
  delete d.body.dataset.botProtect;
  pending[0].onload({ responseText: 'window.ran = true' });
  pending[1].onerror();
  pending[2].ontimeout();
  await w.loadModules();
  await clock.tickAsync(10);
  assert.equal(aborted, 4);
  assert.equal(files.length, 4);
  assert.equal(w.ran, undefined);
});

test('stops module timers, observers, fetch and jQuery without disabling game callbacks', async t => {
  let signal;
  let ajax;
  let aborted = 0;
  const { w, d, clock } = await boot(t, 'screen=overview', {
    setup({ w, $ }) {
      w.fetch = (url, opts) => {
        signal = opts.signal;
        return new Promise(resolve => signal.addEventListener('abort', () => resolve()));
      };
      $.ajax = options => {
        ajax = options;
        return $.Deferred().promise({ abort() { aborted++; } });
      };
    },
    respond(req, file) {
      if (file.startsWith('config/')) {
        const global = [manifests.prod.baseUrl + '/example.js'];
        return req.onload({ responseText: JSON.stringify({ modules: { global } }) });
      }
      req.onload({ responseText: `
        window.actions = 0;
        const action = () => window.actions++;
        new MutationObserver(action).observe(document.body, { childList: true });
        setInterval(action, 200);
        setTimeout(action, 200);
        $.ajax({ url: '/example', success: action });
        fetch('/example');
      ` });
    },
  });
  let gameTicks = 0;
  w.setTimeout(() => gameTicks++, 200);
  d.body.insertAdjacentHTML('beforeend', '<div class="bot-protection-row"></div>');
  await clock.tickAsync(1);
  assert.ok(signal.aborted);
  assert.equal(aborted, 1);
  d.querySelector('.bot-protection-row').remove();
  ajax.success();
  await clock.tickAsync(1000);
  assert.equal(w.actions, 0);
  assert.equal(gameTicks, 1);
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
