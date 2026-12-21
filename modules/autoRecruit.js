// ==UserScript==
// @name         SpeckMichs Auto Recruiter v1 (Bot-Schutz safe)
// @namespace    http://tampermonkey.net/
// @version      1.2
// @description  Automatisiert Masseneinheitenrekrutierung mit UI-Kontrolle (gated by DSGuards) in Die Stämme (DE)
// @author       SpeckMich
// @match        https://*.die-staemme.de/game.php?village=*&screen=train*
// @match        https://*.die-staemme.de/game.php?screen=train*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // Require DSGuards from main.user.js for Bot-Schutz safety
  const { gateInterval, gateTimeout, guardAction } = window.DSGuards || {};
  if (!gateInterval || !gateTimeout || !guardAction) {
    console.warn('[AutoRecruit] DSGuards not available → aborting for safety.');
    return;
  }

  // ---- State / Settings -----------------------------------------------------
  let recruitingEnabled = JSON.parse(localStorage.getItem('recruitingEnabled') || 'true');
  let recruitDelaySeconds = parseInt(localStorage.getItem('recruitDelaySeconds'), 10);
  if (!Number.isFinite(recruitDelaySeconds) || recruitDelaySeconds < 1) recruitDelaySeconds = 5;

  let cancelRecruitLoop = null;   // canceller returned by gateInterval
  let cancelOneShotKick = null;   // canceller returned by gateTimeout
  let cancelReturnTmo = null;     // canceller for the "return" navigation
  let running = null;

  const game = typeof game_data !== 'undefined' ? game_data :
    (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window).game_data;
  const massPage = new URL(location.href).searchParams.get('mode') === 'mass';
  const presetKey = game?.world && game.player?.id
    ? 'dsTools.recruit.' + game.world + '.' + game.player.id : null;
  const unitNames = new Set(Array.isArray(game?.units) ? game.units :
    ['spear', 'sword', 'axe', 'archer', 'spy', 'light', 'marcher', 'heavy', 'ram', 'catapult']);
  const submitSelector = 'input[type="submit"][value="Rekrutieren"]';

  function readPreset() {
    if (!presetKey) return null;
    try {
      const raw = localStorage.getItem(presetKey);
      if (!raw) return null;
      const values = JSON.parse(raw);
      return values && typeof values === 'object' && !Array.isArray(values) ? values : {};
    } catch { return {}; }
  }

  function villageFields() {
    const fields = [];
    for (const form of document.forms) {
      if (!form.querySelector(submitSelector)) continue;
      for (const input of form.querySelectorAll('input[name]')) {
        if (!['text', 'number'].includes(input.type) || input.disabled || input.readOnly) continue;
        // Only accept unit fields containing a village ID, e.g. units[123][spear].
        const parts = input.name.split(/[\[\]_-]+/).filter(Boolean);
        if (parts.length === 3 && ['units', 'train', 'recruit'].includes(parts[0])) parts.shift();
        if (parts.length !== 2) continue;
        const unit = parts.find(part => unitNames.has(part));
        const village = parts.find(part => /^[1-9]\d*$/.test(part));
        if (unit && village) fields.push({ input, key: village + '.' + unit });
      }
    }
    return fields;
  }

  function addPresetControls(container, toggle) {
    if (!massPage || !presetKey) return;
    const save = document.createElement('button');
    const clear = document.createElement('button');
    save.type = clear.type = 'button';
    save.textContent = 'Dorfwerte merken';
    clear.textContent = 'Löschen';
    const status = document.createElement('span');
    function refresh() {
      const preset = readPreset();
      status.textContent = preset ? 'Dorfwerte aktiv' : 'Standard';
      save.disabled = recruitingEnabled;
      clear.disabled = recruitingEnabled || !preset;
      save.title = recruitingEnabled ? 'Zum Bearbeiten Rekrutierung ausschalten' : 'Eingaben der aktuellen Seite speichern';
    }
    save.onclick = () => {
      const fields = villageFields();
      const next = { ...readPreset() };
      if (!fields.length) return alert('Keine dorfbezogenen Einheitenfelder gefunden.');
      for (const { input, key } of fields) {
        const value = input.value.trim();
        if (!/^\d*$/.test(value) || !Number.isSafeInteger(Number(value)) || input.validity.badInput) {
          return alert('Bitte nur ganze, nicht negative Einheitenzahlen eingeben.');
        }
        if (Number(value) > 0) next[key] = Number(value);
        else delete next[key];
      }
      if (!Object.keys(next).length) return alert('Bitte zuerst Einheitenzahlen eintragen.');
      localStorage.setItem(presetKey, JSON.stringify(next));
      refresh();
    };
    clear.onclick = () => {
      localStorage.removeItem(presetKey);
      refresh();
    };
    toggle.addEventListener('click', refresh);
    refresh();
    const controls = document.createElement('div');
    controls.append(status, ' ', save, ' ', clear);
    container.appendChild(controls);
  }

  function fillPreset(preset) {
    const fields = villageFields();
    const forms = new Set();
    for (const { input, key } of fields) {
      const value = preset[key];
      if (Number.isSafeInteger(value) && value > 0) forms.add(input.form);
    }
    for (const { input, key } of fields) {
      if (window.DS_BotGuard?.isActive()) return [];
      if (!forms.has(input.form)) continue;
      const value = preset[key];
      input.value = Number.isSafeInteger(value) && value > 0 ? String(value) : '';
      for (const type of ['input', 'keyup', 'change']) {
        if (window.DS_BotGuard?.isActive()) return [];
        input.dispatchEvent(new Event(type, { bubbles: true }));
      }
    }
    return Array.from(forms, form => form.querySelector(submitSelector));
  }

  // ---- UI -------------------------------------------------------------------
  function createControlPanel() {
    if (document.getElementById('dsu-auto-recruit')) return;

    const container = document.createElement('div');
    container.id = 'dsu-auto-recruit';
    container.className = 'ds-auto-panel';

    const toggleButton = document.createElement('button');
    toggleButton.textContent = recruitingEnabled ? 'Recruiting: ON' : 'Recruiting: OFF';
    toggleButton.type = 'button';
    toggleButton.className = 'ds-auto-toggle';
    toggleButton.setAttribute('aria-pressed', String(recruitingEnabled));

    toggleButton.addEventListener('click', () => {
      if (window.DS_BotGuard?.isActive()) return;
      recruitingEnabled = !recruitingEnabled;
      localStorage.setItem('recruitingEnabled', JSON.stringify(recruitingEnabled));
      toggleButton.textContent = recruitingEnabled ? 'Recruiting: ON' : 'Recruiting: OFF';
      toggleButton.setAttribute('aria-pressed', String(recruitingEnabled));
      if (recruitingEnabled) startRecruiting(); else stopRecruiting();
    });

    container.appendChild(toggleButton);
    const range = document.createElement('div');
    range.className = 'ds-auto-range ds-duration';
    const total = ([hours, minutes, seconds]) => hours * 3600 + minutes * 60 + seconds;
    let parts = (localStorage.getItem('recruitDelayParts') || '').split(',').map(Number);
    if (parts.length !== 3 || total(parts) !== recruitDelaySeconds ||
        parts.some(value => !Number.isInteger(value) || value < 0)) {
      parts = [0, 0, recruitDelaySeconds];
    }

    const fields = ['Hours', 'Minutes', 'Seconds'].map((unit, index) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.value = parts[index];
      label.append(unit, input);
      range.appendChild(label);
      return input;
    });

    range.addEventListener('change', () => {
      const values = fields.map(input => Number(input.value));
      const seconds = total(values);
      if (fields.some(input => !input.validity.valid) || seconds < 1) {
        fields.forEach((input, i) => { input.value = parts[i]; });
        return;
      }
      parts = values;
      recruitDelaySeconds = seconds;
      localStorage.setItem('recruitDelayParts', parts.join(','));
      localStorage.setItem('recruitDelaySeconds', String(recruitDelaySeconds));
      if (recruitingEnabled) {
        stopRecruiting();
        startRecruiting();
      }
    });

    container.appendChild(document.createTextNode('Delay'));
    container.appendChild(range);
    addPresetControls(container, toggleButton);
    if (window.DSUI?.appendPanel) window.DSUI.appendPanel(container);
    else document.body.appendChild(container);
  }

  // ---- Core actions (all gated) --------------------------------------------
  async function clickRecruitButtons() {
    if (running || !recruitingEnabled) return;
    const run = {};
    running = run;
    try {
      await recruit(run);
    } finally {
      if (running === run) running = null;
    }
  }

  async function recruit(run) {
    const preset = readPreset();
    let presetButtons;
    if (preset) {
      if (!massPage || !guardAction(() => { presetButtons = fillPreset(preset); })) return;
      if (!presetButtons.length) return;
    }

    // 1) Fill rows: click all "Truppen einfügen" buttons (staggered & guarded)
    const fillButtons = preset ? [] : Array.from(document.querySelectorAll('input[type="button"][value="Truppen einfügen"]'));
    if (fillButtons.length) {
      for (let i = 0; i < fillButtons.length; i++) {
        const btn = fillButtons[i];
        if (running !== run || !guardAction(() => btn?.click())) return;
        // gentle stagger to avoid burst traffic
        await new Promise(r => setTimeout(r, 120));
      }
    }

    // Let the DOM update. Check cancellation and the guard again before each submit.
    await new Promise(r => setTimeout(r, 500));

    // 3) Click all "Rekrutieren" submit buttons (staggered & guarded)
    const recruitButtons = presetButtons || Array.from(document.querySelectorAll(submitSelector));
    if (recruitButtons.length) {
      for (let i = 0; i < recruitButtons.length; i++) {
        const btn = recruitButtons[i];
        if (running !== run || !btn?.isConnected || !guardAction(() => btn.click())) return;
        await new Promise(r => setTimeout(r, 140));
      }
      // Done
      console.log('[AutoRecruit] ✅ Rekrutierung ausgeführt.');
    } else if (!fillButtons.length) {
      console.log('[AutoRecruit] ⚠️ Keine Rekrutierungsfelder gefunden.');
    }
  }

  function startRecruiting() {
    if (cancelRecruitLoop) return;

    // One immediate (but gated) kick so it starts without waiting a full interval
    cancelOneShotKick = gateTimeout(() => {
      if (recruitingEnabled) clickRecruitButtons();
    }, 300);

    // Main loop—completely Bot-Schutz–aware
    cancelRecruitLoop = gateInterval(() => {
      if (recruitingEnabled) clickRecruitButtons();
    }, recruitDelaySeconds * 1000, {
      jitter: [250, 750],       // small jitter to de-sync across tabs
      requireVisible: false     // keep running even if tab is background; DSGuards still pauses on Bot-Schutz
    });

    // Also schedule a safe return (below)
    scheduleReturnToMass();
    console.log('[AutoRecruit] 🔁 Recruiting gestartet.');
  }

  function stopRecruiting() {
    running = null;
    if (typeof cancelRecruitLoop === 'function') cancelRecruitLoop();
    cancelRecruitLoop = null;

    if (typeof cancelOneShotKick === 'function') cancelOneShotKick();
    cancelOneShotKick = null;

    if (typeof cancelReturnTmo === 'function') cancelReturnTmo();
    cancelReturnTmo = null;

    console.log('[AutoRecruit] ⛔ Recruiting gestoppt.');
  }

  // After acting on a subpage, try to navigate back to the “mass” page (gated)
  function scheduleReturnToMass() {
    if (typeof cancelReturnTmo === 'function') cancelReturnTmo();

    const stored = parseInt(localStorage.getItem('recruitDelaySeconds'), 10);
    const fallbackMs = (Number.isFinite(stored) ? stored : 5) * 1000;

    cancelReturnTmo = gateTimeout(() => {
      const backLink =
        document.querySelector('a[href*="screen=train"][href*="mode=mass"][href*="page=0"]') ||
        document.querySelector('a[href*="screen=train"][href*="mode=mass"]') ||
        document.querySelector('a[href*="screen=train"]');

      if (backLink) {
        guardAction(() => location.assign(backLink.href));
      } else {
        // try again briefly; still gated so it auto-pauses on Bot-Schutz
        scheduleReturnToMass();
      }
    }, fallbackMs);
  }

  // ---- Boot -----------------------------------------------------------------
  function boot() {
    if (document.getElementById('dsu-auto-recruit')) return;
    window.DS_BotGuard?.onChange?.(active => { if (active) running = null; });
    createControlPanel();
    if (recruitingEnabled) startRecruiting();
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    boot();
  } else {
    window.addEventListener('DOMContentLoaded', boot, { once: true });
  }

})();
