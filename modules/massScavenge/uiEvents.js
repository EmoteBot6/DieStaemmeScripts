(function () {
  'use strict';

  const ROOT = (window.DSTools ||= {});
  const NS = (ROOT.massScavenge ||= {});

  const DSGuards = window.DSGuards || null;
  const guardAction = DSGuards?.guardAction ? DSGuards.guardAction.bind(DSGuards) : (fn) => fn();
  const DS_BotGuard = window.DS_BotGuard || null;
  const isBotGuardActive = () => !!DS_BotGuard?.isActive?.();
  const shouldAbortForBotGuard = (ev) => {
    if (!isBotGuardActive()) return false;
    if (ev?.preventDefault) ev.preventDefault();
    return true;
  };

  const boundRoots = new WeakSet();

  // A page refresh can replace the whole screen after boot. Bind the new
  // root before the first event reaches it, including keyboard edits.
  function bindRestoredScreen(event) {
    const root = event.target.closest?.('#scavenge_mass_screen');
    if (root && !boundRoots.has(root)) bindOnce();
  }
  document.addEventListener('click', bindRestoredScreen, true);
  document.addEventListener('input', bindRestoredScreen, true);

  function bindOnce() {
    const root = document.querySelector('#scavenge_mass_screen');
    if (!root || boundRoots.has(root)) return;
    boundRoots.add(root);
    root.addEventListener('input', event => {
      if (event.target.closest('.ds-mass-config')) root.querySelector('.ds-mass-apply-status')?.remove();
    });

    // Cloned DOM can retain data attributes without retaining event listeners.
    function onButton(selector, handler) {
      root.addEventListener('click', event => {
        const button = event.target.closest?.(selector);
        if (button && root.contains(button)) handler(event, button);
      }, true);
    }

    // Änderungen an Dorf-Checkboxen direkt speichern
    root.addEventListener('change', ev => {
      if (shouldAbortForBotGuard(ev)) return;
      const target = ev.target;
      if (!target?.classList?.contains('villageUnitToggle')) return;

      const vId = target.dataset.village;
      const unit = target.dataset.unit;
      if (!vId || !unit) return;

      const st = NS.settings.loadSettings();
      st.perVillage ||= {};
      const raw = NS.settings.getVillageConfig(vId);
      const toggles = target.closest('.ds-mass-village-units').querySelectorAll('input.villageUnitToggle:checked');
      raw.units = Array.from(toggles, cb => cb.dataset.unit);
      st.perVillage[vId] = raw;
      NS.settings.saveSettings(st);
    });

    // Scavenge-Modus (oben): optimized | sameDuration | evenSplit
    root.addEventListener('change', ev => {
      if (shouldAbortForBotGuard(ev)) return;
      const target = ev.target;
      if (!target || target.id !== 'ds-mass-mode-select') return;

      const val = String(target.value || '');
      const st = NS.settings.loadSettings();
      st.scavengeMode = (val === 'sameDuration' || val === 'evenSplit' || val === 'optimized')
        ? val
        : 'optimized';
      NS.settings.saveSettings(st);
    });

    // Global-Template: Checkboxen
    root.addEventListener('change', ev => {
      if (shouldAbortForBotGuard(ev)) return;
      const target = ev.target;
      if (!target?.classList?.contains('globalUnitToggle')) return;
      const unit = target.dataset.unit;
      if (!unit) return;

      const st = NS.settings.loadSettings();
      st.globalTemplate ||= { units: null, max: {} };

      const toggles = target.closest('tr').querySelectorAll('input.globalUnitToggle');
      const units = Array.from(toggles).filter(cb => cb.checked).map(cb => cb.dataset.unit);
      st.globalTemplate.units = units.length === toggles.length ? null : units;
      NS.settings.saveSettings(st);
    });

    // Änderungen an Max-Inputs direkt speichern
    root.addEventListener('input', ev => {
      if (shouldAbortForBotGuard(ev)) return;
      const target = ev.target;
      if (!target?.classList?.contains('villageUnitMax')) return;

      const vId = target.dataset.village;
      const unit = target.dataset.unit;
      if (!vId || !unit) return;

      const st = NS.settings.loadSettings();
      st.perVillage ||= {};
      const raw = NS.settings.getVillageConfig(vId);

      const val = parseInt(target.value, 10);
      if (Number.isFinite(val) && val > 0) raw.max[unit] = val;
      else delete raw.max[unit];

      st.perVillage[vId] = raw;
      NS.settings.saveSettings(st);
    });

    // Global-Template: Max-Inputs
    root.addEventListener('input', ev => {
      if (shouldAbortForBotGuard(ev)) return;
      const target = ev.target;
      if (!target?.classList?.contains('globalUnitMax')) return;

      const unit = target.dataset.unit;
      if (!unit) return;

      const st = NS.settings.loadSettings();
      st.globalTemplate ||= { units: null, max: {} };
      st.globalTemplate.max ||= {};

      const val = parseInt(target.value, 10);
      if (Number.isFinite(val) && val > 0) st.globalTemplate.max[unit] = val;
      else delete st.globalTemplate.max[unit];

      NS.settings.saveSettings(st);
    });

    const gridSelector = '.candidate-squad-widget:not(.ds-mass-config)';
    onButton(gridSelector + ' a.fill-all', (event, button) => {
      if (shouldAbortForBotGuard(event)) return;
      event.preventDefault();
      const grid = button.closest(gridSelector);
      const enabled = NS.logic.collectEnabledUnitsForFillAll();
      grid.querySelectorAll('a.units-entry-all[data-unit]').forEach(link => {
        if (enabled.includes(link.dataset.unit)) guardAction(() => link.click());
      });
    });

    onButton(gridSelector + ' button.SendMassScav', event => {
      if (shouldAbortForBotGuard(event)) return;
      event.preventDefault();
      NS.autoRunner.toggle();
    });

    // Defaults speichern (Units + Max pro Dorf)
    onButton('.ds-mass-save', function (e) {
      if (shouldAbortForBotGuard(e)) return;
      e.preventDefault();

      const st = NS.settings.loadSettings();
      const perVillage = {};

      document.querySelectorAll('.ds-mass-village-units input.villageUnitToggle').forEach(cb => {
        const vId = cb.dataset.village;
        const unit = cb.dataset.unit;
        if (!vId || !unit) return;

        const cell = cb.closest('td');
        const maxInput = cell ? cell.querySelector('.villageUnitMax') : null;

        if (!perVillage[vId]) perVillage[vId] = { units: [], max: {} };

        if (cb.checked && !perVillage[vId].units.includes(unit)) perVillage[vId].units.push(unit);

        if (maxInput) {
          const val = parseInt(maxInput.value, 10);
          if (Number.isFinite(val) && val > 0) perVillage[vId].max[unit] = val;
        }
      });

      Object.assign(st.perVillage, perVillage);
      st.enabledUnits = null; // ab jetzt pro Dorf
      if (!NS.settings.saveSettings(st)) return;

      try {
        if (window.UI && typeof window.UI.SuccessMessage === 'function') {
          window.UI.SuccessMessage('Einstellungen gespeichert.');
        }
      } catch { /* ignore */ }

      console.log('[DSMassScavenger] Defaults pro Dorf gespeichert:', st);
    });

    // Defaults löschen
    onButton('.ds-mass-clear', function (e) {
      if (shouldAbortForBotGuard(e)) return;
      e.preventDefault();
      localStorage.removeItem(NS.constants.LS_KEY_SETTINGS);
      root.querySelector('.ds-mass-apply-status')?.remove();

      // Per-Dorf UI reset
      document.querySelectorAll('.ds-mass-village-units input.villageUnitToggle').forEach(cb => { cb.checked = true; });
      document.querySelectorAll('.ds-mass-village-units input.villageUnitMax').forEach(inp => { inp.value = ''; });

      // Global UI reset
      document.querySelectorAll('#ds-mass-global-units-row input.globalUnitToggle').forEach(cb => { cb.checked = true; });
      document.querySelectorAll('#ds-mass-global-units-row input.globalUnitMax').forEach(inp => { inp.value = ''; });
      const modeSel = document.getElementById('ds-mass-mode-select');
      if (modeSel) modeSel.value = NS.settings.DEFAULT_SETTINGS.scavengeMode;

      console.log('[DSMassScavenger] Defaults gelöscht, alle Units aktiviert & Max-Werte zurückgesetzt.');
    });

    // Apply-to-all
    onButton('.ds-mass-apply-all', function (e, button) {
      if (shouldAbortForBotGuard(e)) return;
      e.preventDefault();

      const rootRow = button.closest('#ds-mass-global-units-row');
      if (!rootRow) return;

      const selectedUnits = [];
      rootRow.querySelectorAll('input.globalUnitToggle:checked').forEach(cb => {
        const u = cb.dataset.unit;
        if (u) selectedUnits.push(u);
      });

      const maxCfg = {};
      rootRow.querySelectorAll('input.globalUnitMax').forEach(inp => {
        const u = inp.dataset.unit;
        if (!u) return;
        const val = parseInt(inp.value, 10);
        if (Number.isFinite(val) && val > 0) maxCfg[u] = val;
      });

      // Semantik:
      //   null => default/all (wenn wirklich alle angehakt)
      //   []   => ausdrücklich keine
      const total = rootRow.querySelectorAll('input.globalUnitToggle').length;
      const unitsVal = (total && selectedUnits.length === total) ? null : selectedUnits;

      let status = button.parentElement.querySelector('.ds-mass-apply-status');
      if (!status) {
        status = document.createElement('span');
        status.className = 'ds-mass-apply-status';
        status.setAttribute('role', 'status');
        button.after(status);
      }
      if (!total) {
        status.textContent = 'Keine Einheiten gefunden.';
        return;
      }
      const st = NS.settings.loadSettings();
      st.enabledUnits = null;
      st.globalTemplate = { units: unitsVal, max: maxCfg };
      st.appliedTemplate = { units: unitsVal, max: maxCfg };
      // Apply replaces previous overrides, including villages on other pages.
      st.perVillage = {};
      if (!NS.settings.saveSettings(st)) {
        status.textContent = 'Speichern fehlgeschlagen.';
        return;
      }

      root.querySelectorAll('.ds-mass-village-units input.villageUnitToggle').forEach(cb => {
        cb.checked = unitsVal === null || unitsVal.includes(cb.dataset.unit);
      });
      root.querySelectorAll('.ds-mass-village-units input.villageUnitMax').forEach(inp => {
        inp.value = maxCfg[inp.dataset.unit] ?? '';
      });
      status.textContent = 'Angewendet (' + selectedUnits.length + '/' + total + ' Einheiten)';
      window.UI?.SuccessMessage?.('Vorlage auf alle Dörfer angewendet.');
    });
  }

  NS.uiEvents = { bindOnce };
})();
