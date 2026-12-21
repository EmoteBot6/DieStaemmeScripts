const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('../helpers/loader');
const { only } = require('../helpers/manifest');

const twForge = 'https://twforge.net/worlds/de123/planner/plans/123';
const ultimate = 'https://ds-ultimate.de/tools/attackPlanner/32/edit/plan-1_A';
const game = 'https://de123.die-staemme.de/game.php';
const forgeRow = `
  <table><tbody><tr class="mat-mdc-row">
    <td class="mat-column-source"><a href="${game}?screen=info_village&id=2"></a></td>
    <td class="mat-column-target"><a href="${game}?screen=info_village&id=7"></a></td>
    <td class="mat-column-remaining">00:00:15</td>
    <td class="mat-column-arrival">12.06.2026, 14:01:30</td>
    <td class="mat-column-type">Unterstützung</td>
    <td class="mat-column-template">
      <mat-chip><img alt="spear">alle</mat-chip>
      <mat-chip><img alt="axe">8+1</mat-chip>
      <mat-chip><img alt="unknown">50</mat-chip>
    </td>
  </tr></tbody></table>`;

async function planner(t, url, html) {
  const tabs = [];
  let signal;
  let protection;
  const ctx = await boot(t, url, {
    html, execute: true,
    store: { dsToolsModulePrefsV2: only('confirmEnhancerMap', 'autoSender', 'timingSaver', 'ultimateAutoSender', 'twForgeAutoSender') },
    setup({ w }) {
      w.GM.addValueChangeListener = (key, fn) => {
        if (key === 'dsToolsBotGuard') {
          protection = fn;
          return;
        }
        assert.equal(key, 'auto_close_signal');
        signal = fn;
      };
      w.GM_openInTab = href => {
        const tab = { url: new URL(href), closed: false, close() { this.closed = true; } };
        tabs.push(tab);
        return tab;
      };
    },
  });
  return {
    ...ctx, tabs,
    stop: () => protection('dsToolsBotGuard', {}, { game: ctx.clock.now + 60000 }, true),
    notify: token => signal('auto_close_signal', null, { token, status: 'sent', delayMs: 200 }),
  };
}

test('a game warning during the TwForge handoff prevents further writes and tab opening', async t => {
  const { w, d, store, clock, tabs, stop } = await planner(t, twForge, forgeRow);
  const write = w.GM.setValue;
  w.GM.setValue = async (key, value) => {
    await write(key, value);
    if (key === 'pending_arrival') stop();
  };
  d.querySelector('.mat-column-remaining').textContent = '00:00:09';
  await clock.tickAsync(2000);
  assert.ok(store.pending_arrival);
  assert.equal(w.DS_BotGuard.isActive(), true);
  assert.equal(store.pending_command_type, undefined);
  assert.equal(store.pending_units, undefined);
  assert.equal(tabs.length, 0);
});

test('a new planner waits for shared warning state before loading any code', async t => {
  const { w, requests } = await boot(t, ultimate, {
    setup({ w, store, clock }) {
      w.GM.addValueChangeListener = () => {};
      store.dsToolsBotGuard = { game: clock.now + 60000 };
    },
  });
  assert.equal(w.DS_BotGuard.isActive(), true);
  assert.equal(requests.length, 0);
});

async function verifyTab({ tabs, notify, clock }) {
  assert.equal(tabs.length, 1);
  const [tab] = tabs;
  const params = tab.url.searchParams;
  assert.equal(tab.url.origin, 'https://de123.die-staemme.de');
  assert.equal(params.get('village'), '2');
  assert.equal(params.get('target'), '7');
  assert.equal(params.get('screen'), 'place');
  const token = params.get('autotoken');
  assert.ok(token);
  notify('different-token');
  await clock.tickAsync(250);
  assert.equal(tab.closed, false);
  notify(token);
  await clock.tickAsync(199);
  assert.equal(tab.closed, false);
  await clock.tickAsync(1);
  assert.equal(tab.closed, true);
}

test('TwForge hands off a single row when its countdown crosses the threshold', async t => {
  const ctx = await planner(t, twForge, forgeRow);
  const { d, clock, store, tabs } = ctx;
  assert.equal(tabs.length, 0);
  d.querySelector('.mat-column-remaining').textContent = '00:00:09';
  await clock.tickAsync(2000);
  await verifyTab(ctx);
  assert.deepEqual(store.pending_units.units, { spear: 9999, axe: 9 });
  assert.equal(store.pending_arrival.arrivalStr, '12.06.2026 14:01:30');
  assert.equal(store.pending_arrival.target, '7');
  assert.match(store.pending_command_type.commandType, /unterst/i);
});

test('TwForge ignores expired rows and keeps its disabled state during polling', async t => {
  const { d, w, clock, tabs, store } = await planner(t, twForge, forgeRow);
  d.querySelector('.mat-column-remaining').textContent = '00:00:00';
  await clock.tickAsync(500);
  d.querySelector('#twf_toggle_btn').click();
  d.querySelector('.mat-column-remaining').textContent = '00:00:08';
  await clock.tickAsync(500);
  assert.equal(w.localStorage.twf_auto_sender_enabled, 'false');
  assert.equal(tabs.length, 0);
  assert.equal(store.pending_units, undefined);
});

test('DS-Ultimate countdown and timing capture share the same row and close only the matching tab', async t => {
  const ctx = await planner(t, ultimate, `
    <table id="data1"><tr id="plan7">
      <td><a href="${game}?screen=place&village=2&target=7">Send</a></td>
      <td><img id="type_img" data-content="Angriff"></td>
      <td><countdown date=""></countdown></td>
      <td></td><td></td><td></td><td></td><td></td>
      <td>12.06.2026 14:01:30.123</td>
    </tr></table>`);
  const { d, clock, store, tabs } = ctx;
  d.querySelector('countdown').setAttribute('date', String(Math.floor(clock.now / 1000) + 13));
  await clock.tickAsync(1600);
  assert.equal(tabs.length, 0);
  await clock.tickAsync(2500);
  await verifyTab(ctx);
  assert.equal(store.pending_command_type.commandType, 'Angriff');
  assert.equal(store.pending_arrival.village, '2');
  assert.equal(store.pending_arrival.target, '7');
  assert.deepEqual(store.pending_arrival.arrivalParts, {
    day: 12, month: 6, year: 2026, hour: 14, minute: 1, second: 30,
  });
});
