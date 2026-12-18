/* global ModuleLoader */
(async function () {
  'use strict';

  const params = new URLSearchParams(location.search);
  if (params.get('screen') !== 'place') return;

  // Skripte aus demselben Verzeichnis laden wie dieses Modul. Der CDN-Cache
  // für UI-Assets kann noch eine ältere Version von master enthalten.
  const moduleUrl = window.modules?.place?.find(entry => entry.id === 'calcMassScavenge')?.url;
  if (!moduleUrl) {
    console.error('[MassScav][FATAL] Modul-URL fehlt im Manifest.');
    return;
  }

  window.DSTools ||= {};
  const NS = (window.DSTools.massScavenge ||= {});
  if (NS.loading || NS.autoRunner) return;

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
      const url = new URL(`${part}.js`, moduleUrl).href;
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
