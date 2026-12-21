// at top of confirmEnhancer.js
const CACHE_BUCKET_MS = 60_000;
const cacheBust = (u) => u + (u.includes("?") ? "&" : "?") + "_cb=" + Math.floor(Date.now()/CACHE_BUCKET_MS);

// resolve right before use (after DS_ASSETS_BASE is set by bootstrap)
function uiUrl(rel) {
  const base = (window.DS_ASSETS_BASE || "").replace(/\/$/, "");
  return cacheBust(`${base}/ui/${rel}`);
}




// --- kleine Wait-Helper ---
const delay = (ms) => new Promise(r => setTimeout(r, ms));
async function waitFor(predicate, { timeout=3000, interval=50 } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (predicate()) return true; } catch {}
    await delay(interval);
  }
  return false;
}
const waitForUiLib = (ms=3000) =>
  waitFor(() => typeof window.UI_LIB?.createToggleButton === "function",
          { timeout: ms, interval: 50 });

// --- State ---
let sendTimeInit = false;
let autoSendEnabled = false;
let countdownTimer = null;
let pendingSend = null;
const GM_API = (typeof GM !== 'undefined' && GM && typeof GM.setValue === 'function') ? GM : null;
let closeSignalSentFor = null;
const TOKEN_SESSION_KEY = 'ds_auto_token';
const CLOSE_AFTER_SEND_KEY = 'ds_auto_close_after_send';
const CLOSE_AFTER_SEND_TS_KEY = 'ds_auto_close_after_send_ts';

function markCloseAfterSend() {
  try {
    sessionStorage.setItem(CLOSE_AFTER_SEND_KEY, '1');
    sessionStorage.setItem(CLOSE_AFTER_SEND_TS_KEY, String(Date.now()));
  } catch {}
}

function getAutoToken() {
  try {
    const urlToken = (new URL(location.href).searchParams.get('autotoken') || '').trim();
    if (urlToken) {
      sessionStorage.setItem(TOKEN_SESSION_KEY, urlToken);
      return urlToken;
    }
    return (sessionStorage.getItem(TOKEN_SESSION_KEY) || '').trim();
  } catch {
    try { return (sessionStorage.getItem(TOKEN_SESSION_KEY) || '').trim(); } catch { return ''; }
  }
}

async function signalAutoCloseSent(delayMs = 2000) {
  if (window.DS_BotGuard?.isActive() || !GM_API || !isAutoFlow()) return;
  const token = getAutoToken();
  if (!token || closeSignalSentFor === token) return;
  markCloseAfterSend();
  closeSignalSentFor = token;

  try {
    sessionStorage.removeItem('ds_auto_flow');
    sessionStorage.removeItem(TOKEN_SESSION_KEY);
  } catch {}

  try {
    await GM_API.setValue('auto_close_signal', {
      token,
      status: 'sent',
      delayMs,
      createdAt: Date.now(),
    });
  } catch {}

  // fallback: close this tab directly as well
  if (window.DS_BotGuard?.isActive()) return;
  setTimeout(() => {
    try { window.close(); } catch {}
    setTimeout(() => {
      try {
        if (!window.closed) {
          location.replace('about:blank');
          window.close();
        }
      } catch {}
    }, 150);
  }, delayMs);
}

function isAutoFlow() {
  const u = new URL(location.href);
  const byParam   = u.searchParams.get('auto') === '1';
  const byToken   = !!(u.searchParams.get('autotoken') || '').trim();
  const bySession = sessionStorage.getItem('ds_auto_flow') === '1';
  return byParam || byToken || bySession;
}

// optional: hält auto=1 sichtbar (kosmetisch)
function ensureAutoParamVisible() {
  if (!isAutoFlow()) return;
  const u = new URL(location.href);
  if (u.searchParams.get('auto') !== '1') {
    u.searchParams.set('auto', '1');
    history.replaceState(null, '', u);
  }
}

// UI + Logik wirklich einschalten
function enableAutoSendUI() {
  autoSendEnabled = true;
  const btn = document.getElementById('autoSendToggle');
  if (btn && typeof btn.setState === 'function') {
    btn.setState(true); // neuer Toggle-Button
  } else {
    // Fallback für ganz alten Button (sollte nicht mehr nötig sein)
    const $btn = $('#autoSendToggle');
    if ($btn.length) {
      $btn.text('Automatik: AN').css('background', '#4caf50').css('color', '#fff');
    }
  }
}

function formatTimes(epoch) {
  const z = n => (n < 10 ? "0" : "") + n;
  const d = new Date(epoch * 1000);
  return `${z(d.getDate())}.${z(d.getMonth()+1)} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}

function initCommandUI() {
  if (window.DS_BotGuard?.isActive()) return;
  const screen = (typeof unsafeWindow !== 'undefined' && unsafeWindow?.game_data?.screen)
    || window.game_data?.screen || new URLSearchParams(location.search).get('screen');
  if (
    (screen === 'map' || screen === 'place') &&
    $('#place_confirm_units').length > 0 &&
    $('.sendTime').length === 0 &&
    !sendTimeInit
  ) {
    sendTimeInit = true;
    ensureAutoParamVisible();

    $.get(
      $('.village_anchor').first().find('a').first().attr('href'),
      function (html) {
        let $cc = $(html).find('.commands-container');
        let $commandTable = $('form[action*="action=command"]').find('table').first();
        let w = (screen === 'map')
          ? '100%'
          : ($('#content_value').width() - $commandTable.width() - 10) + 'px';

        // 1) „Abschick Counter“-Zelle einfügen
        $commandTable
          .css('float', 'left')
          .find('tr').last()
          .after('<tr><td>Abschick Counter:</td><td class="sendTime">-</td></tr>');

        // 2) Ankunftszeit-Eingaben
        $commandTable.find('tr').last().after(`
          <tr>
            <td style="white-space: nowrap;">Ankunftszeit:</td>
            <td>
              <div class="ds-arrival-fields">
                <span>
                  <input type="number" id="arrivalDay" min="1" max="31" placeholder="TT" aria-label="Tag"> .
                  <input type="number" id="arrivalMonth" min="1" max="12" placeholder="MM" aria-label="Monat">
                </span>
                <span>
                  <input type="number" id="arrivalHour" min="0" max="23" placeholder="HH" aria-label="Stunde"> :
                  <input type="number" id="arrivalMinute" min="0" max="59" placeholder="MM" aria-label="Minute"> :
                  <input type="number" id="arrivalSecond" min="0" max="59" placeholder="SS" aria-label="Sekunde">
                </span>
              </div>
            </td>
          </tr>
        `);

        // 2a) Felder für Tag/Monat sofort mit heutigem Datum befüllen
        const jetzt = new Date();
        $('#arrivalDay').val(jetzt.getDate());
        $('#arrivalMonth').val(jetzt.getMonth() + 1);

        // (Optional) Planner-Übernahme
        pickupArrivalFromPlanner();

        // 3) (Optional) Date+Time-Picker-Container
        $commandTable.find('tr').last().after(`
          <tr>
            <td>Datum und Uhrzeit:</td>
            <td><div id="ds-date-picker"></div></td>
          </tr>
        `);
        // The loader downloads the two controls and this module in parallel.
        const picker = document.getElementById("ds-date-picker");
        waitFor(() => typeof window.DATEPICKER?.mount === "function").then(ready => {
          if (window.DS_BotGuard?.isActive() || !ready || !picker?.isConnected) return;
          window.DATEPICKER.mount({
            container: picker,
            onApply: () => { if (typeof manualUpdateCountdown === "function") manualUpdateCountdown(); }
          });
        });

        // 4) Auto-Senden-Button (UI-Komponente)
        if ($('#autoSendToggle').length === 0) {
          const $row = $('<tr>');
          $row.append('<td style="white-space: nowrap;">Automatisch <br> abschicken:</td>');
          const $cell = $('<td>');
          $row.append($cell);
          $commandTable.find('tr').last().after($row);

          waitForUiLib(3000).then(async ok => {
            if (window.DS_BotGuard?.isActive() || !$cell[0].isConnected) return;
            if (!ok) {
              console.warn('UI_LIB nicht verfügbar – versuche später erneut');
              setTimeout(() => { if (!$('#autoSendToggle').length) initCommandUI(); }, 200);
              return;
            }
            try {
              window.UI_LIB.ensureCss?.(uiUrl("datePicker.css"), "ds-datepicker-css");
              const btn = await window.UI_LIB.createToggleButton({
                id: "autoSendToggle",
                initial: autoSendEnabled,
                cssUrl: uiUrl("toggleButton.css"),
                htmlUrl: uiUrl("toggleButton.html"),
                onChange: (state) => {
                  autoSendEnabled = state;
                  if (!state) cancelPendingSend();
                }
              });
              if (window.DS_BotGuard?.isActive() || !$cell[0].isConnected) return;
              $cell[0].appendChild(btn);

              // Auto-Flow: Auto-Senden aktivieren
              if (isAutoFlow() && !autoSendEnabled) enableAutoSendUI();
            } catch (e) {
              if (window.DS_BotGuard?.isActive()) return;
              console.warn("toggle button failed", e);
              setTimeout(() => { if (!$('#autoSendToggle').length) initCommandUI(); }, 300);
            }
          });
        } else {
          if (isAutoFlow() && !autoSendEnabled) enableAutoSendUI();
        }

        // 5) Listener Ankunftszeit -> Countdown aktualisieren
        $('#arrivalDay, #arrivalMonth, #arrivalHour, #arrivalMinute, #arrivalSecond')
          .on('change', manualUpdateCountdown);

        // 6) Commands-Panel andocken
        if ($cc.length > 0) {
          const $commandPanel = $('<div id="command-panel"></div>').css({
            'float': 'right',
            'width': w,
            'display': 'block',
            'max-height': $commandTable.height(),
            'overflow': 'scroll'
          });

          const $clonedTable = $cc.find('table').clone();
          $commandPanel.append($clonedTable).append('<br><div style="clear:both;"></div>');
          $commandTable.closest('table').after($commandPanel);

          // Rückkehr-Befehle entfernen
          $commandPanel.find('tr.command-row').filter(function () {
            return $(this).find('img[src*="/return_"], img[src*="/back.png"]').length > 0;
          }).remove();

          // Delegierter Click-Handler
          $commandPanel.on('click', 'tr.command-row', function () {
            const $this = $(this);

            // a) Dauer auslesen
            let durationText = $commandTable
              .find('td:contains("Dauer:"),td:contains("Duur:"),td:contains("Duration:")')
              .next().text().trim();
            let [h, m, s] = durationText.split(':').map(x => parseInt(x, 10) || 0);
            let durationInSeconds = h * 3600 + m * 60 + s;

            // b) Endzeit aus <span class="timer">
            let endTime = parseInt($this.find('span.timer').data('endtime'), 10);
            if (isNaN(endTime) || durationInSeconds === 0) {
              $('.sendTime').html('Keine gültigen Zeitdaten');
              $('#sendCountdown')?.remove();
              clearTabCountdown();
              return;
            }

            // c) Ankunftszeit in Input-Felder schreiben
            let arrivalDate = new Date(endTime * 1000);
            $('#arrivalDay').val(arrivalDate.getDate());
            $('#arrivalMonth').val(arrivalDate.getMonth() + 1);
            $('#arrivalHour').val(arrivalDate.getHours());
            $('#arrivalMinute').val(arrivalDate.getMinutes());
            $('#arrivalSecond').val(arrivalDate.getSeconds());

            // d) Sendepunkt berechnen
            let sendTime = endTime - durationInSeconds;

            scheduleSend(sendTime);

            // i) Zeile hervorheben
            $(this).closest('table').find('td').css('background-color', '');
            $(this).find('td').css('background-color', '#FFF68F');
          });

          // Timer für Standardanzeigen aktivieren
          $('.widget-command-timer').addClass('timer');
          Timing.tickHandlers.timers.initTimers('widget-command-timer');

          // Safety: Auto-Flow
          if (isAutoFlow() && $('#autoSendToggle').length && !autoSendEnabled) {
            enableAutoSendUI();
          }
        } 

        // 7) „Start Ankunfts-Senden“-Button binden
        $('#startArrivalSend').off('click').on('click', function () {
          const heute = new Date();
          const year  = heute.getFullYear();

          const day    = parseInt($('#arrivalDay').val(), 10);
          const month  = parseInt($('#arrivalMonth').val(), 10);
          const hour   = parseInt($('#arrivalHour').val(), 10);
          const minute = parseInt($('#arrivalMinute').val(), 10);
          const second = parseInt($('#arrivalSecond').val(), 10);

          if ([day, month, hour, minute, second].some(x => isNaN(x))) {
            alert('Bitte alle Felder ausfüllen!');
            return;
          }

          const arrivalEpoch = Math.floor(new Date(year, month - 1, day, hour, minute, second).getTime() / 1000);

          const durationText = $commandTable
            .find('td:contains("Dauer:"),td:contains("Duur:"),td:contains("Duration:")')
            .next().text().trim();
          const [h2, m2, s2] = durationText.split(':').map(x => parseInt(x, 10) || 0);
          const durationInSeconds2 = h2 * 3600 + m2 * 60 + s2;

          const sendEpoch = arrivalEpoch - durationInSeconds2;
          if (sendEpoch < Math.floor(serverNowMs() / 1000)) {
            alert('Abschickzeit liegt in der Vergangenheit!');
            return;
          }
          scheduleSend(sendEpoch);
        });
      }
    );
  }
}

function manualUpdateCountdown() {
  const heute = new Date();
  const year  = heute.getFullYear();

  let day     = parseInt($('#arrivalDay').val(), 10);   if (isNaN(day))   day = heute.getDate();
  let month   = parseInt($('#arrivalMonth').val(), 10); if (isNaN(month)) month = heute.getMonth()+1;
  const hour   = parseInt($('#arrivalHour').val(), 10);
  const minute = parseInt($('#arrivalMinute').val(), 10);
  const second = parseInt($('#arrivalSecond').val(), 10);
  if ([day, month, hour, minute, second].some(x => isNaN(x))) return clearTabCountdown();

  const arrivalEpoch = Math.floor(new Date(year, month - 1, day, hour, minute, second).getTime() / 1000);

  const $commandTable = $('form[action*="action=command"]').find('table').first();
  const durationText = $commandTable
    .find('td:contains("Dauer:"),td:contains("Duur:"),td:contains("Duration:")')
    .next().text().trim();
  const [h, m, s] = durationText.split(':').map(x => parseInt(x, 10) || 0);
  const durationSeconds = h * 3600 + m * 60 + s;

  const sendEpoch = arrivalEpoch - durationSeconds;

  scheduleSend(sendEpoch);
}

function serverNowMs() {
  try {
    const now = Number(Timing.getCurrentServerTime());
    if (Number.isFinite(now) && now > 0) return now < 1e12 ? now * 1000 : now;
  } catch {}
  return Date.now();
}

// Keep this countdown separate from the game's timers, which may reload on expiry.
function scheduleSend(sendEpoch) {
  clearTabCountdown();
  if (window.DS_BotGuard?.isActive() || !Number.isFinite(sendEpoch)) return;
  $('.sendTime').html(
    formatTimes(sendEpoch) +
    ' (<span id="sendCountdown" class="sendTimer" data-endtime="' + sendEpoch + '">-</span>)'
  );
  const counter = document.getElementById('sendCountdown');
  const submit = document.getElementById('troop_confirm_submit');
  if (!counter || !submit) return;
  const due = sendEpoch * 1000;
  const scheduledInTime = due >= Math.floor(serverNowMs() / 1000) * 1000;
  function tick() {
    if (!counter.isConnected || !submit.isConnected) return;
    const remaining = due - serverNowMs();
    const seconds = Math.max(0, Math.ceil(remaining / 1000));
    const pad = n => String(n).padStart(2, '0');
    counter.textContent = Math.floor(seconds / 3600) + ':' +
      pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
    if (remaining > 0) {
      countdownTimer = setTimeout(tick, Math.min(1000, remaining));
      return;
    }
    countdownTimer = null;
    if (!scheduledInTime || !autoSendEnabled || remaining <= -1000) return;
    // Preserve the existing delay within the requested send second.
    const at = due + 400 + Math.random() * 200;
    pendingSend = setTimeout(() => {
      pendingSend = null;
      if (!autoSendEnabled || !counter.isConnected || !submit.isConnected) return;
      const late = serverNowMs() - due;
      if (late < 0 || late >= 1000 || !isVisible($(submit)) || submit.disabled) return;
      const send = () => {
        signalAutoCloseSent(1800);
        if (window.DS_BotGuard?.isActive()) return;
        submit.click();
        clearTabCountdown();
      };
      if (window.DSGuards?.guardAction) window.DSGuards.guardAction(send);
      else send();
    }, Math.max(0, at - serverNowMs()));
  }
  tick();
}

function clearTabCountdown() {
  clearTimeout(countdownTimer);
  countdownTimer = null;
  cancelPendingSend();
  if (document.getElementById('sendCountdown')) $('.sendTime').text('-');
}

function cancelPendingSend() {
  clearTimeout(pendingSend);
  pendingSend = null;
}

window.DS_BotGuard?.onChange?.(active => {
  if (!active) return;
  clearTabCountdown();
  autoSendEnabled = false;
  document.getElementById('autoSendToggle')?.setState?.(false);
});

function isVisible($el) { return $el.length > 0 && $el.is(':visible'); }

// A map or rally point can stay open indefinitely before a confirmation appears.
function syncConfirmation(records = []) {
  const submit = document.getElementById('troop_confirm_submit');
  if (!submit && !sendTimeInit) return;
  if (submit && records.length && !records.some(record =>
    record.type === 'childList' || record.target.contains(submit))) return;
  if (submit && isVisible($(submit))) {
    if (!sendTimeInit) initCommandUI();
  } else if (sendTimeInit) {
    sendTimeInit = false;
    clearTabCountdown();
  }
}
const observer = new MutationObserver(syncConfirmation);
observer.observe(document.body, {
  childList: true, subtree: true, attributes: true,
  attributeFilter: ['class', 'style', 'hidden', 'open'],
});
syncConfirmation();

$(document).on('click', '#troop_confirm_submit', () => {
  if (window.DS_BotGuard?.isActive()) return;
  clearTabCountdown();
  const token = getAutoToken();
  if (!token) return;
  signalAutoCloseSent(1800);
});

// --- Planner-Übernahme ---
async function pickupArrivalFromPlanner() {
  try {
    const p = await GM.getValue('pending_arrival', null);
    if (!p || window.DS_BotGuard?.isActive()) return;

    if (!p.createdAt || (Date.now() - p.createdAt) > 10 * 60 * 1000) {
      await GM.setValue('pending_arrival', null);
      return;
    }

    const u = new URL(location.href);
    const v = u.searchParams.get('village');
    if (p.village && v && p.village !== v) return;

    const ok = () =>
      $('#arrivalDay').length &&
      $('#arrivalMonth').length &&
      $('#arrivalHour').length &&
      $('#arrivalMinute').length &&
      $('#arrivalSecond').length;

    let retries = 0;
    while (!ok() && retries < 100) { await new Promise(r => setTimeout(r, 100)); retries++; }
    if (!ok()) return;

    let parts = p.arrivalParts;
    if (!parts) {
      const m = (p.arrivalStr || '').match(/^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})/);
      if (m) parts = { day:+m[1], month:+m[2], year:+m[3], hour:+m[4], minute:+m[5], second:+m[6] };
    }
    if (!parts) return;

    $('#arrivalDay').val(parts.day);
    $('#arrivalMonth').val(parts.month);
    $('#arrivalHour').val(parts.hour);
    $('#arrivalMinute').val(parts.minute);
    $('#arrivalSecond').val(parts.second);

    if (typeof manualUpdateCountdown === 'function') manualUpdateCountdown();
    await GM.setValue('pending_arrival', null);
  } catch (e) {
    console.warn('pickupArrivalFromPlanner error', e);
  }
}
