// ==UserScript==
// @name         DS → AM Farm Auto Clicker
// @namespace    speckmich.amfarm
// @version      0.1.4
// @description  Auto-Klick für Farm-Assistent (A/B) mit UI + DSGuards
// @match        https://*.die-staemme.de/game.php?*&screen=am_farm*
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  /* -------------------- CONTEXT GATE -------------------- */
  const params = new URL(location.href).searchParams;
  if (params.get('screen') !== 'am_farm') return;

  /* -------------------- DS GUARDS -------------------- */
  const { guardAction } = window.DSGuards || {};

  if (!guardAction) {
    console.warn('[AMFarm] DSGuards fehlen – Script läuft UNGESCHÜTZT.');
  }

  /* -------------------- STATE -------------------- */
  function readNumber(key, fallback, min = 1) {
    const n = Number(localStorage.getItem('amfarm_' + key));
    return Number.isFinite(n) && n >= min && n <= 2147483647 ? n : fallback;
  }

  const state = {
    enabled: localStorage.getItem('amfarm_enabled') === 'true',
    delay: readNumber('delay', 300),
    reload: readNumber('reload', 5000),
    delayMax: readNumber('delayMax', 0),
    reloadMax: readNumber('reloadMax', 0),
    maxDist: readNumber('maxDist', 0, 0),
    button: localStorage.getItem('amfarm_button') === 'b' ? 'b' : 'a',
    fallback: localStorage.getItem('amfarm_fallback') !== 'false',
  };

  let timer = null;

  function saveState() {
    localStorage.setItem('amfarm_enabled', JSON.stringify(state.enabled));
    localStorage.setItem('amfarm_delay', state.delay);
    localStorage.setItem('amfarm_reload', state.reload);
    localStorage.setItem('amfarm_delayMax', state.delayMax);
    localStorage.setItem('amfarm_reloadMax', state.reloadMax);
    localStorage.setItem('amfarm_maxDist', state.maxDist);
    localStorage.setItem('amfarm_button', state.button);
    localStorage.setItem('amfarm_fallback', JSON.stringify(state.fallback));
  }

  /* -------------------- CORE -------------------- */
  function isClickable(btn) {
    if (!btn) return false;
    if (btn.offsetParent === null) return false;
    if (btn.closest('[disabled], [aria-disabled="true"], [inert], .disabled, .farm_icon_disabled')) return false;
    const style = getComputedStyle(btn);
    if (style.pointerEvents === 'none' || style.visibility === 'hidden') return false;
    return true;
  }

  function availableButton(row, key) {
    return Array.from(row.querySelectorAll('.farm_icon_' + key))
      .find(btn => isClickable(btn) && !btn.classList.contains('farm_icon_' + key + '_disabled'));
  }

  function interval(key) {
    const min = state[key];
    const max = Math.max(min, state[key + 'Max']);
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  function distanceColumn() {
    const header = document.querySelector('#plunder_list th')?.closest('tr');
    return Array.from(header?.cells || []).findIndex(cell =>
      /entfernung|distance/i.test(cell.textContent) ||
      [cell, ...cell.querySelectorAll('[data-title], [title], [alt]')].some(el =>
        ['data-title', 'title', 'alt'].some(attr => /entfernung|distance/i.test(el.getAttribute(attr))))
    );
  }

  function distanceTo(row, column) {
    const text = row.cells[column]?.textContent.trim().replace(',', '.');
    if (text && /^\d+(\.\d+)?$/.test(text)) return Number(text);

    const game = typeof game_data !== 'undefined' ? game_data :
      (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window).game_data;
    const village = game?.village;
    const coords = row.textContent.match(/\b(\d{1,3})\|(\d{1,3})\b/);
    if (!coords || village?.x == null || village?.y == null) return NaN;
    return Math.hypot(coords[1] - village.x, coords[2] - village.y);
  }

  function outOfUnits() {
    const messages = document.querySelectorAll('.popup_box_content, .popup_content, .error_box, .error, #error, #error_box, .error-message, #plunder_list .info_box');
    return Array.from(messages).some(el => el.getClientRects().length &&
      /nicht (?:genügend|genug|ausreichend) (?:einheiten|truppen)|not enough (?:units|troops)/i.test(el.textContent.replace(/\s+/g, ' ')));
  }

  function start() {
    if (timer !== null) return;
    state.enabled = true;
    saveState();
    updateToggle();
    const rows = document.querySelectorAll('#plunder_list tr[id^="village_"]');
    const column = state.maxDist ? distanceColumn() : -1;
    const reloadAt = Date.now() + interval('reload');
    let index = 0;
    let pending = null;
    let exhausted = null;

    function reload() {
      if (!state.enabled) return;
      if (!guardAction) return location.reload();
      if (!guardAction(() => location.reload())) timer = setTimeout(reload, interval('reload'));
    }

    function click(row, key, button) {
      if (guardAction) {
        if (!guardAction(() => button.click())) return false;
      } else button.click();
      pending = { row, key, rejected: !exhausted && outOfUnits() };
      timer = setTimeout(next, interval('delay'));
      return true;
    }

    // Only retry an explicit troop shortage, never a timeout or a guard refusal.
    function next() {
      if (!state.enabled) return;
      if (pending?.rejected || outOfUnits()) {
        // The first popup may still be fading after the alternate click.
        if (exhausted && Date.now() < reloadAt) {
          timer = setTimeout(next, interval('delay'));
          return;
        }
        if (state.fallback && pending && !exhausted && pending.key === state.button) {
          const { row, key } = pending;
          exhausted = key;
          const other = key === 'a' ? 'b' : 'a';
          const button = row.isConnected && availableButton(row, other);
          if (button && click(row, other, button)) return;
        }
      } else {
        while (index < rows.length) {
          const row = rows[index++];
          if (!row.isConnected) continue;
          if (state.maxDist > 0 && !(distanceTo(row, column) <= state.maxDist)) continue;
          let key = state.button;
          let button = key !== exhausted && availableButton(row, key);
          if (!button && state.fallback) {
            key = key === 'a' ? 'b' : 'a';
            button = key !== exhausted && availableButton(row, key);
          }
          if (!button) continue;
          if (click(row, key, button)) return;
          break;
        }
      }
      timer = setTimeout(reload, Math.max(0, reloadAt - Date.now()));
    }
    next();
  }

  function stop() {
    state.enabled = false;
    saveState();
    updateToggle();

    clearTimeout(timer);
    timer = null;
  }

  /* -------------------- UI -------------------- */
  let toggleBtn;

  function updateToggle() {
    toggleBtn.textContent = state.enabled ? 'AM Farm: ON' : 'AM Farm: OFF';
    toggleBtn.style.backgroundColor = state.enabled ? '#4CAF50' : '#f44336';
  }

  function createUI() {
    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed',
      top: '130px',
      right: '20px',
      zIndex: 9999,
      background: '#f9f9f9',
      border: '1px solid #ccc',
      borderRadius: '8px',
      padding: '10px',
      width: '170px',
      fontSize: '13px',
      boxShadow: '0 0 6px rgba(0,0,0,0.2)',
    });

    const title = document.createElement('div');
    title.textContent = 'Farm-Assistent';
    title.style.fontWeight = 'bold';
    title.style.marginBottom = '6px';
    box.appendChild(title);

    toggleBtn = document.createElement('button');
    Object.assign(toggleBtn.style, {
      width: '100%',
      marginBottom: '6px',
      border: 'none',
      color: '#fff',
      padding: '6px',
      cursor: 'pointer',
      fontWeight: 'bold',
    });
    toggleBtn.onclick = () => (state.enabled ? stop() : start());
    box.appendChild(toggleBtn);

    for (const key of ['delay', 'reload']) {
      box.appendChild(label(key === 'delay' ? 'Delay (ms)' : 'Reload (ms)'));
      const range = document.createElement('div');
      range.style.display = 'flex';
      const min = numberInput(key, key + ' Min. (ms)');
      const max = numberInput(key + 'Max', key + ' Max. (ms, optional)');
      max.placeholder = 'fest';
      max.title = 'Leer lassen für einen festen Wert';
      max.min = min.value;
      min.addEventListener('change', () => {
        max.min = min.value;
        if (max.value && !max.validity.valid) {
          max.value = '';
          state[key + 'Max'] = 0;
          saveState();
        }
      });
      range.append(min, ' – ', max);
      box.appendChild(range);
    }

    box.appendChild(label('Max. Entfernung (0 = aus)'));
    box.appendChild(numberInput('maxDist', 'Max. Entfernung'));

    box.appendChild(label('Button'));
    const select = document.createElement('select');
    select.style.width = '100%';
    select.innerHTML = `
      <option value="a">A</option>
      <option value="b">B</option>
    `;
    select.value = state.button;
    select.onchange = () => {
      state.button = select.value;
      saveState();
    };
    box.appendChild(select);

    const fallbackWrap = document.createElement('label');
    Object.assign(fallbackWrap.style, {
      display: 'block',
      marginTop: '8px',
      cursor: 'pointer',
      userSelect: 'none',
    });

    const fallbackInput = document.createElement('input');
    fallbackInput.type = 'checkbox';
    fallbackInput.checked = state.fallback;
    fallbackInput.style.marginRight = '6px';
    fallbackInput.onchange = () => {
      state.fallback = fallbackInput.checked;
      saveState();
    };

    fallbackWrap.appendChild(fallbackInput);
    fallbackWrap.appendChild(document.createTextNode('Use other button if blocked'));
    box.appendChild(fallbackWrap);

    if (window.DSUI?.appendPanel) window.DSUI.appendPanel(box);
    else document.body.appendChild(box);
    updateToggle();
  }

  function label(text) {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.marginTop = '6px';
    return el;
  }

  function numberInput(key, title) {
    const input = document.createElement('input');
    const optional = key.endsWith('Max');
    input.type = 'number';
    input.min = key === 'maxDist' ? '0' : '1';
    input.max = '2147483647';
    input.step = key === 'maxDist' ? 'any' : '1';
    input.required = !optional;
    input.setAttribute('aria-label', title);
    input.value = optional && !state[key] ? '' : state[key];
    input.style.width = '100%';
    input.style.minWidth = '0';
    input.onchange = () => {
      if (!input.validity.valid) {
        input.value = optional && !state[key] ? '' : state[key];
        return;
      }
      state[key] = Number(input.value);
      saveState();
    };
    return input;
  }

  /* -------------------- INIT -------------------- */
  function init() {
    if (window.__amFarmAutoInitialized) return;
    window.__amFarmAutoInitialized = true;

    createUI();
    if (state.enabled) start();
  }

  document.readyState === 'loading'
    ? document.addEventListener('DOMContentLoaded', init)
    : init();

})();
