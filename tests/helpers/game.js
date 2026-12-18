const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const timers = require('@sinonjs/fake-timers');
const jquery = require('jquery');

const root = join(__dirname, '../..');
const read = file => readFileSync(join(root, file), 'utf8');

// Each test gets a new realm, clock, DOM and localStorage. Pass the same GM
// store to multiple realms to model userscript settings shared across worlds.
function game(t, query, html = '', store = {}) {
  const console = new VirtualConsole();
  const errors = [];
  const navigations = [];
  console.on('jsdomError', error => {
    if (error.message.startsWith('Not implemented: navigation')) navigations.push(error);
    else errors.push(error);
  });
  console.on('error', (...args) => errors.push(args));

  const url = query.startsWith('https://') ? query : 'https://de123.die-staemme.de/game.php?' + query;
  const { window: w } = new JSDOM('<!doctype html><body>' + html + '</body>', {
    url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console,
  });
  const d = w.document;
  const clock = timers.withGlobal(w).install({
    now: Date.UTC(2026, 5, 12, 12),
    toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  });
  w.Math.random = () => 0.5;
  // jsdom removes the DOM as it closes a window. An active observer would
  // otherwise see that teardown as a page update after storage is gone.
  const observers = new Set();
  w.MutationObserver = class extends w.MutationObserver {
    constructor(callback) {
      super(callback);
      observers.add(this);
    }
  };
  t.after(() => {
    for (const observer of observers) observer.disconnect();
    clock.uninstall();
    w.close();
    assert.deepEqual(errors, [], 'Unexpected errors in ' + url + '\n' + errors.join('\n'));
  });

  // Even a request caught by the userscript should fail the test.
  function unexpectedRequest(...args) {
    const error = new Error('Unmocked network request: ' + (args[0]?.url ?? args[1] ?? args[0]));
    errors.push(error);
    throw error;
  }
  w.XMLHttpRequest.prototype.open = unexpectedRequest;
  w.fetch = w.GM_xmlhttpRequest = unexpectedRequest;
  const $ = jquery(w);
  w.GM = {
    getValue: async (key, fallback) => structuredClone(Object.hasOwn(store, key) ? store[key] : fallback),
    setValue: async (key, value) => { store[key] = structuredClone(value); },
  };
  w.game_data = {
    village: { x: 500, y: 500, id: 2, buildings: {} },
    world: w.location.hostname.split('.')[0], player: { id: 123 },
    screen: new URL(url).searchParams.get('screen'), locale: 'de_DE',
    features: { AccountManager: { active: false } },
  };
  // Standalone module tests can block guarded actions. main.user.js installs
  // its real guards in the integration tests.
  w.DSGuards = {
    guardAction(fn) {
      if (w.block) return false;
      fn();
      return true;
    },
    gateInterval(fn, delay) {
      const id = w.setInterval(fn, delay);
      return () => w.clearInterval(id);
    },
    gateTimeout(fn, delay) {
      const id = w.setTimeout(fn, delay);
      return () => w.clearTimeout(id);
    },
  };
  w.alert = message => { w.lastAlert = message; };

  // jsdom has no layout engine. Actual geometry is checked in Chromium.
  const proto = w.HTMLElement.prototype;
  const visible = el => el.isConnected && !el.closest('[hidden]') && el.style.display !== 'none';
  Object.defineProperty(proto, 'innerText', {
    get() { return this.textContent; },
    set(value) { this.textContent = value; },
  });
  Object.defineProperty(proto, 'offsetParent', {
    get() { return visible(this) ? this.parentElement : null; },
  });
  proto.getClientRects = function () { return visible(this) ? [{}] : []; };
  proto.scrollIntoView = () => {};

  const run = file => w.eval('"use strict";\n' + read(file) + '\n//# sourceURL=' + file);
  return { w, d, $, clock, store, run, errors, navigations };
}

module.exports = { game, read, root };
