const manifests = {
  dev: require('../../config/manifest.dev.json'),
  prod: require('../../config/manifest.prod.json'),
};

function entries(route) {
  if (route.url) return [route];
  return Object.values(route).flatMap(entries);
}

function only(...ids) {
  return Object.fromEntries(entries(manifests.prod.routes).map(({ id }) => [id, ids.includes(id)]));
}

module.exports = { manifests, entries, only };
