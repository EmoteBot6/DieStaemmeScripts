/* global ModuleLoader */
(async function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  if (params.get('screen') !== 'place') return;

  const ASSETS = (window.DS_ASSETS_BASE || '').replace(/\/$/, '');
  if (!ASSETS) {
    console.error('[MassScav][FATAL] DS_ASSETS_BASE ist nicht gesetzt.');
    return;
  }

  window.DSTools ||= {};
  const NS = (window.DSTools.massScavenge ||= {});
  if (NS.loading || NS.autoRunner) return;

  const BASE = `${ASSETS}/modules/massScavenge`;

  // Auf dem Versammlungsplatz reicht der Schalter. Der Rechner braucht die
  // folgenden Module in genau dieser Reihenfolge.
  const parts = params.get('mode') === 'scavenge_mass'
    ? ['constants', 'settings', 'massConfig', 'ui', 'logic', 'autoRunner', 'uiEvents', 'boot']
    : ['autoRunner'];

  NS.loading = true;
  try {
    // main.user.js wertet dieses Modul im Gültigkeitsbereich von ModuleLoader aus.
    // So lädt das Userscript selbst die Dateien per GM_xmlhttpRequest, auch von localhost.
    const loader = new ModuleLoader();
    for (const part of parts) {
      if (window.DS_BotGuard?.isActive()) return;
      const url = `${BASE}/${part}.js`;
      await loader.loadAll([url]);
      if (window.DS_BotGuard?.isActive()) return;
      if (part !== 'boot' && !NS[part]) {
        throw new Error(`Modul konnte nicht initialisiert werden: ${url}`);
      }
    }
  } catch (err) {
    console.error('[MassScav] LOAD FAILED', err);
  } finally {
    NS.loading = false;
  }
})();
