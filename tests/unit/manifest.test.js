const test = require('node:test');
const assert = require('node:assert/strict');
const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { Script } = require('node:vm');
const { read, root } = require('../helpers/game');
const { entries, manifests } = require('../helpers/manifest');

test('local and live manifests offer identical routes, IDs, defaults and descriptions', () => {
  assert.deepEqual(manifests.dev.routes, manifests.prod.routes);
  assert.equal(new URL(manifests.dev.baseUrl).hostname, 'localhost');
  for (const base of [manifests.prod.baseUrl, manifests.prod.assetsBase]) {
    assert.equal(new URL(base).protocol, 'https:');
  }
});

test('each settings ID identifies a single script with consistent defaults across screens', () => {
  const known = new Map();
  for (const [screen, route] of Object.entries(manifests.prod.routes)) {
    const seen = new Set();
    for (const { id, url, defaultEnabled } of entries(route)) {
      assert.match(id, /^\w+$/);
      assert.match(url, /^(modules|menu|ui)\/[\w./-]+\.js$/);
      assert.equal(typeof defaultEnabled, 'boolean', id);
      assert.ok(!seen.has(id), 'Duplicate ID on ' + screen + ' / ' + id);
      seen.add(id);
      if (known.has(id)) assert.deepEqual(known.get(id), { url, defaultEnabled }, id);
      known.set(id, { url, defaultEnabled });
      // Check exact case even on Windows, where opening the wrong case succeeds.
      let dir = root;
      for (const part of url.split('/')) {
        assert.ok(readdirSync(dir).includes(part), 'Missing or mis-cased path ' + url);
        dir = join(dir, part);
      }
    }
  }
});

for (const file of new Set(['main.user.js', ...entries(manifests.prod.routes).map(entry => entry.url)])) {
  test('strict loader syntax / ' + file, () => {
    new Script('"use strict";\n' + read(file), { filename: file });
  });
}
