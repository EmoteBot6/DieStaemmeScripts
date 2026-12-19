const assert = require('node:assert/strict');
const { game, read } = require('./game');
const { manifests } = require('./manifest');

// Route tests record the requested modules without starting them. Pass
// execute: true to exercise the real code, including nested GM requests.
async function boot(t, query, {
  env = 'prod', html = '', store = {}, execute = false, setup, respond,
} = {}) {
  const ctx = game(t, query, html, store);
  const { w, clock, run } = ctx;
  const manifest = manifests[env];
  const manifestPath = 'config/manifest.' + env + '.json';
  const requests = [];
  const files = [];
  setup?.(ctx);
  w.GM_xmlhttpRequest = req => {
    const url = new URL(req.url);
    requests.push(url);
    assert.equal(req.method, 'GET');
    assert.match(url.searchParams.get('_cb') ?? '', /^\d+$/);
    url.search = '';
    // Module JS must come from the manifest's code origin. In production
    // the CDN for UI assets may still contain an older version.
    const base = manifest.baseUrl + '/';
    assert.ok(url.href.startsWith(base), 'Unexpected code origin: ' + url);
    const file = url.href.slice(base.length);
    assert.ok(!file.includes('..'));
    const isManifest = file === manifestPath;
    if (file === 'ui/autoPanels.css') return req.onload({ status: 200, responseText: read(file) });
    if (!isManifest) files.push(file);
    if (respond) return respond(req, file, ctx);
    const responseText = isManifest || execute ? read(file) : '';
    w.setTimeout(() => req.onload({ status: 200, responseText }), 1);
  };
  run('main.user.js');
  await clock.tickAsync(100);
  return { ...ctx, requests, files };
}

module.exports = { boot };
