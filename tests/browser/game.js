const { test: base, expect } = require('@playwright/test');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { manifests, only } = require('../helpers/manifest');
const { massScreen, singleScreen } = require('../helpers/scavenge');

const root = resolve(__dirname, '../..');
const read = file => readFileSync(resolve(root, file), 'utf8');
const origin = 'https://de262.die-staemme.de';
const manifest = manifests.prod;
const scripts = [
  'ui/autoPanels.css', 'ui/toggleButton.html', 'ui/toggleButton.css', 'ui/datePicker.css',
  'ui/toggleButton.js', 'ui/datePicker.js', 'modules/confirmEnhancer.js', 'modules/autoSender.js',
  'modules/massSupportFilter.js', 'modules/baseUI.js', 'modules/incOrganizer.js',
  'modules/tooltip.js', 'modules/mapTravelRange.js',
  'modules/autoRecruit.js', 'modules/farmAssistantAuto.js',
  'config/manifest.prod.json', 'modules/scavenger.calc.js', 'modules/scavenger.auto.js', 'modules/babaFarmer.js',
  ...['massScavenger', 'constants', 'settings', 'massConfig', 'logic', 'ui', 'uiEvents', 'autoRunner', 'boot']
    .map(name => 'modules/massScavenge/' + name + '.js'),
  'modules/notification.js',
];
const responses = Object.fromEntries(scripts.map(path => [manifest.baseUrl + '/' + path, read(path)]));
for (const path of scripts) {
  if (path.startsWith('ui/')) responses[manifest.assetsBase + '/' + path] = read(path);
  const devPath = path.replace('manifest.prod.json', 'manifest.dev.json');
  responses[manifests.dev.baseUrl + '/' + devPath] = read(devPath);
}

const test = base.extend({
  openGame: async ({ page, context }, use) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    // No HTTP server, browser extension, real account or outgoing traffic.
    await context.route('**/*', route => {
      const req = route.request();
      const url = new URL(req.url());
      const unitIcon = url.origin === origin && url.pathname.startsWith('/graphic/unit/');
      if (req.resourceType() === 'image' && (url.hostname === 'pbs.twimg.com' || unitIcon)) {
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>',
        });
      }
      if (req.resourceType() === 'document' && req.method() === 'GET' &&
          url.origin === origin && url.pathname === '/game.php') {
        let body = '';
        if (url.searchParams.get('mode') === 'scavenge_mass') {
          body = massScreen([1, 2].map(village_id => ({ village_id, unit_counts_home: { spear: 50, light: 20 } })));
        } else if (url.searchParams.get('mode') === 'scavenge') {
          body = singleScreen;
        } else if (url.searchParams.get('screen') === 'map') {
          body = '<div id="map_wrap"></div><div id="map_legend"></div>';
        }
        return route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><body><table><tr id="menu_row"></tr></table><div id="content_value">' + body + '</div></body>',
        });
      }
      errors.push('Unexpected request ' + req.url());
      return route.abort();
    });

    await use(async (query, ids, order = []) => {
      await page.addInitScript(({ responses, prefs, order }) => {
        if (!localStorage.getItem('prefs')) localStorage.prefs = JSON.stringify(prefs);
        if (!localStorage.getItem('dsu_scavenger_auto_enabled')) localStorage.dsu_scavenger_auto_enabled = 'false';
        window.GM = {
          async getValue(key, fallback) {
            if (key === 'dsToolsModulePrefsV2') return JSON.parse(localStorage.prefs);
            return JSON.parse(localStorage.getItem('gm.' + key) ?? 'null') ?? fallback;
          },
          async setValue(key, value) {
            const name = key === 'dsToolsModulePrefsV2' ? 'prefs' : 'gm.' + key;
            localStorage.setItem(name, JSON.stringify(value));
          },
        };
        // Release module responses in a specified order, without sleeps.
        const pending = new Map();
        window.GM_xmlhttpRequest = req => {
          const url = req.url.split('?')[0];
          if (req.method !== 'GET' || !Object.hasOwn(responses, url)) {
            console.error('Unexpected GM request ' + req.url);
            return req.onerror();
          }
          const complete = () => req.onload({ status: 200, responseText: responses[url] });
          const file = url.split('/').pop();
          if (!order.includes(file)) return complete();
          pending.set(file, complete);
          while (pending.has(order[0])) pending.get(order.shift())();
        };
        window.addEventListener('DOMContentLoaded', () => {
          window.game_data = {
            world: 'de262', village: { id: 13366 }, player: { id: 42 },
            screen: new URL(location.href).searchParams.get('screen'),
          };
          window.eval(responses.jquery);
          if (new URL(location.href).searchParams.get('mode') === 'scavenge') {
            // Simulate the userscript seeing jQuery only through the game window.
            const jq = window.jQuery.noConflict(true);
            window.unsafeWindow = {
              $: jq, jQuery: jq, ScriptAPI: { register() {} },
              game_data: { ...window.game_data, units: ['spear'] },
            };
          }
          window.eval(responses.main);
        });
      }, {
        prefs: only(...ids), order,
        responses: { ...responses, jquery: read(require.resolve('jquery')), main: read('main.user.js') },
      });
      await page.goto(origin + '/game.php?village=13366&' + query);
    });
    expect(errors).toEqual([]);
  },
});

module.exports = { test, expect };
