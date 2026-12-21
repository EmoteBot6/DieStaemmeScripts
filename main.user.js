// ==UserScript==
// @name         SpeckMichs Die Stämme Tool Collection
// @namespace    https://github.com/EmoteBot6
// @version      3.6.3
// @description  Erweitert die Die Stämme Erfahrung mit einigen Tools und Skripten
// @author       SpeckMich
// @connect      raw.githubusercontent.com
// @connect      localhost
// @connect      cdn.jsdelivr.net
// @connect      discord.com
// @match        https://*.die-staemme.de/game.php?*
// @match        https://*ds-ultimate.de/tools/attackPlanner/*
// @match        https://twforge.net/worlds/*/planner/plans/*
// @icon         https://pbs.twimg.com/profile_images/1456997417807716357/oX-R0v9l_400x400.png
// @updateURL    https://raw.githubusercontent.com/EmoteBot6/DieStaemmeScripts/master/main.user.js
// @downloadURL  https://raw.githubusercontent.com/EmoteBot6/DieStaemmeScripts/master/main.user.js
// @grant        GM_xmlhttpRequest
// @grant        GM.setValue
// @grant        GM.getValue
// @grant        GM_getValue
// @grant        GM.addValueChangeListener
// @grant        GM_openInTab
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @run-at       document-end
// ==/UserScript==

(() => {
  "use strict";

  /** ---------------------------------------
   *  Basis-Konfiguration (Fallback)
   *  --------------------------------------*/
  const CONFIG = {
    cacheBustIntervalSec: 60,
    modules: {
      global: [],
      place: [],
      map: [],
    },
  };

  // --- Global BotGuard -------------------------------------------------------
  if (window.__DS_BOOTSTRAPPED__ || window.DS_BotGuard) return;
  // A protected page never loads a manifest. The alert must be available
  // before the very first scan, independently of the module loader.
  const ENV_KEY = "dsToolsEnv";
  const DEFAULT_ENV = "prod";
  const MANIFEST_URLS = {
    prod: "https://raw.githubusercontent.com/EmoteBot6/DieStaemmeScripts/master/config/manifest.prod.json",
    dev: "http://localhost:8123/config/manifest.dev.json",
  };
  const PREFS_KEY = "dsToolsModulePrefsV2";
  const USER_SETTINGS_KEY = "dsToolsUserSettings";
  const LEGACY_PREFS_KEY = "dsToolsModulePrefs";
  let discordEnabled;
  const notifyBotGuard = createBotGuardNotifier();

  const DS_BotGuard = (() => {
    const markers = [
      '[id*="bot_protect" i]', '[class*="bot_protect" i]',
      '[id*="bot-protect" i]', '[class*="bot-protect" i]',
      '[id*="botprotect" i]', '[class*="botprotect" i]',
      '[id*="bot_check" i]', '[class*="bot_check" i]', '[id*="bot-check" i]', '[class*="bot-check" i]',
      '[id*="botcheck" i]', '[class*="botcheck" i]',
      '[id*="captcha" i]', '[class*="captcha" i]', ".cf-turnstile",
      'iframe[src*="captcha" i]', 'iframe[src*="challenges.cloudflare.com" i]',
    ].join(",");
    const prompts = [
      ".questlog", "#questlog", "#questlog_new", ".quest", ".popup_box", ".popup_box_content",
      ".popup_content", ".ui-dialog", '[role="dialog"]', "dialog", "#content_value h2",
      '[id^="popup_box_"]', '[role="alert"]:not(#ds-botguard-banner)',
    ].join(",");
    const warning = /bot[\s_-]*(?:schutz|protect|check|verification)|captcha|cloudflare[\s_-]*turnstile/i;
    const hintAttrs = ["title", "data-title", "data-tooltip", "aria-label", "alt", "onclick", "href", "src", "style"];
    const hints = hintAttrs.map(name => "[" + name + "]").join(",");

    function visible(el) {
      // Fixed-position badges and empty CAPTCHA placeholders can have no offsetParent.
      if (el.closest("[hidden]")) return false;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
      return el.getClientRects().length > 0;
    }

    function hasHint(el) {
      return hintAttrs.some(name => warning.test(el.getAttribute(name) || ""));
    }

    function detected() {
      for (const el of document.querySelectorAll("[data-bot-protect], [data-bot-protection]")) {
        for (const value of [el.dataset.botProtect, el.dataset.botProtection]) {
          if (value != null && !/^(?:0|false|off|none|disabled|inactive)$/i.test(value.trim())) return true;
        }
      }
      for (const el of document.querySelectorAll(markers)) {
        if (visible(el)) return true;
      }
      // #new_quest ("Neu") is also present on ordinary pages. Only stop for
      // an actual protection prompt, including icon-only questlog entries.
      for (const el of document.querySelectorAll(prompts)) {
        const text = el.textContent;
        if ((hasHint(el) || (warning.test(text) && warning.test(el.innerText ?? text))) && visible(el)) return true;
        for (const child of el.querySelectorAll(hints)) {
          if (hasHint(child) && visible(child)) return true;
        }
      }
      return false;
    }

    const LS_KEY = "ds_tools_bot_active";
    const GM_KEY = "dsToolsBotGuard";
    const source = crypto.randomUUID();
    const listeners = new Set();
    let local = false;
    let stopped = false;
    let channel;
    try { channel = new BroadcastChannel("ds-tools-botguard"); } catch {}

    function mountBanner() {
      if (!document.body || document.getElementById("ds-botguard-banner")) return;
      const div = document.createElement("div");
      div.id = "ds-botguard-banner";
      div.role = "alert";
      div.style.cssText =
        "position:fixed;left:12px;bottom:12px;z-index:99999;padding:8px 10px;border-radius:10px;background:#b91c1c;color:#fff;font:12px/1.35 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.25);pointer-events:none";
      div.textContent = "Bot-Schutz erkannt – DS-Tools gestoppt. Nach der Prüfung Seite neu laden.";
      document.body.appendChild(div);
    }

    // One-way stop for this document. Removing the prompt only withdraws
    // this page's warning for future loads. It never restarts existing tabs.
    function stop() {
      if (stopped) return;
      stopped = true;
      for (const fn of listeners) {
        try { fn(true); } catch (error) { console.warn("[DS-Tools] BotGuard", error); }
      }
      listeners.clear();
      mountBanner();
      for (const panel of document.querySelectorAll(
        "#ds-panel-container, #dsu_auto_sender_panel, #twf_auto_sender_panel, #ds-tools-settings, " +
        "#tkk-queue, #rb_panel, #rs_container, #autoSendToggle"
      )) panel.inert = true;
    }

    // Keep separate entries for simultaneous prompts. Expire orphaned entries
    // on future loads in case a browser crash prevented pagehide cleanup.
    const renewalMs = 60_000;
    const sharedStorage = typeof GM !== "undefined" && typeof GM.addValueChangeListener === "function";
    let renewal;
    let shared = {};

    function liveWarnings(state) {
      if (state === true) {
        // An older version wrote a single flag and a separate timestamp.
        const stamp = Number(localStorage.getItem("ds_tools_bot_stamp")) || Date.now();
        return stamp + 3 * renewalMs > Date.now() ? { legacy: stamp + 3 * renewalMs } : {};
      }
      return Object.fromEntries(Object.entries(state || {}).filter(([, until]) =>
        until === true || until > Date.now()));
    }

    function readLocal() {
      try { return liveWarnings(JSON.parse(localStorage.getItem(LS_KEY))); }
      catch { return {}; }
    }

    function publish(active) {
      const current = readLocal();
      shared = liveWarnings(shared);
      if (active) {
        current[source] = shared[source] = Date.now() + 3 * renewalMs;
      } else {
        delete current[source];
        delete shared[source];
      }
      try { localStorage.setItem(LS_KEY, JSON.stringify(Object.keys(current).length ? current : false)); } catch {}
      try { channel?.postMessage({ type: "botguard", source, active }); } catch {}
      if (sharedStorage) {
        try {
          Promise.resolve(GM.setValue(GM_KEY, { ...shared })).catch(error =>
            console.warn("[DS-Tools] BotGuard sync", error));
        } catch (error) { console.warn("[DS-Tools] BotGuard sync", error); }
      }
    }

    function setLocal(next) {
      if (next === local) return;
      local = next;
      clearInterval(renewal);
      if (local) {
        stop();
        // A remote stop may already have fired the cleanup callbacks. Only
        // an actual warning on this page is responsible for a Discord alert.
        notifyBotGuard();
        renewal = setInterval(() => publish(true), renewalMs);
      }
      publish(local);
    }

    let suspended = false;
    function scan() {
      if (suspended) return;
      setLocal(detected());
      if (stopped) mountBanner();
    }

    function checkMutations(records) {
      // Ignore plain countdown text outside prompts. Never throttle insertions
      // or attribute changes, even when they arrive in consecutive microtasks.
      if (records.some(record => {
        if (record.type === "attributes") return true;
        if (record.type === "childList" &&
            [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1)) return true;
        const el = record.type === "characterData" ? record.target.parentElement : record.target;
        return el?.closest?.(prompts + ",style");
      })) scan();
    }
    const observer = new MutationObserver(checkMutations);
    observer.observe(document, {
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ["data-bot-protect", "data-bot-protection", "id", "class", "hidden",
        "role", "open", ...hintAttrs],
    });

    function checkLocalStorage(value = null) {
      if (stopped) return;
      if (value) {
        try { if (Object.keys(liveWarnings(JSON.parse(value))).length) stop(); } catch {}
      }
      if (Object.keys(readLocal()).length) stop();
    }
    window.addEventListener("storage", event => {
      if (event.key === LS_KEY) checkLocalStorage(event.newValue);
    });
    if (channel) channel.onmessage = ({ data }) => {
      if (data?.type === "botguard" && data.active) stop();
    };

    // GM storage also reaches the external planners and other game worlds.
    async function watchShared() {
      if (!sharedStorage) return;
      let changed = false;
      function receive(value) {
        shared = liveWarnings(value);
        if (Object.keys(shared).length) stop();
        if (local && !shared[source]) publish(true);
      }
      try {
        await GM.addValueChangeListener(GM_KEY, (_, old, value) => {
          changed = true;
          receive(value);
        });
        const initial = await GM.getValue(GM_KEY, {});
        if (!changed) receive(initial);
      } catch (error) {
        console.warn("[DS-Tools] BotGuard sync", error);
      }
    }

    scan();
    checkLocalStorage();
    const ready = watchShared();
    window.addEventListener("pagehide", () => {
      suspended = true;
      setLocal(false);
    });
    window.addEventListener("pageshow", () => {
      suspended = false;
      checkLocalStorage();
      scan();
    });
    window.addEventListener("resize", scan);
    window.addEventListener("load", scan);
    document.addEventListener("visibilitychange", scan);
    for (const event of ["transitionstart", "transitionend", "animationstart", "animationend"]) {
      document.addEventListener(event, scan, true);
    }

    return {
      ready,
      isActive() {
        // A click can follow a DOM change in the very same JavaScript task,
        // before the observer's callback runs.
        if (!stopped) checkMutations(observer.takeRecords());
        checkLocalStorage();
        return stopped;
      },
      isLocal: () => local,
      onChange(fn) {
        if (stopped) fn(true);
        else listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
  })();

  window.DS_BotGuard = DS_BotGuard;

  function createBotGuardNotifier() {
    let attempted = false;

    const getWorld = () => {
      try {
        return (window.game_data && game_data.world) || location.hostname;
      } catch {
        return location.hostname;
      }
    };

    const PLAYER_NAME_KEY = "__ds_tools_player_name";

    const getCachedPlayerName = () => {
      try {
        return sessionStorage.getItem(PLAYER_NAME_KEY) || "";
      } catch {
        return "";
      }
    };

    const cachePlayerName = (name) => {
      if (!name || name === "Unbekannt" || name === "unknown") return;
      try {
        sessionStorage.setItem(PLAYER_NAME_KEY, name);
      } catch {}
    };

    const getPlayer = () => {
      // preferred DOM path (same as incReminder)
      const el =
        document.querySelector(
          'td.menu-column-item a[href*="screen=info_player"]'
        ) || document.querySelector('#topdisplay a[href*="info_player"]');
      if (el && el.textContent) {
        const name = el.textContent.trim();
        if (name) {
          cachePlayerName(name);
          return name;
        }
      }

      // fallback: game_data
      try {
        const gd = window.game_data && game_data.player && game_data.player.name;
        if (gd) {
          const name = String(gd);
          cachePlayerName(name);
          return name;
        }
      } catch {}

      // cached (session)
      const cached = getCachedPlayerName();
      return cached || "Unbekannt";
    };

    function configuredWebhook(settings, prefs, legacy, env) {
      // Mirror the disabled-by-default global entry when startup is blocked.
      const manifest = MANIFEST_URLS[env] || MANIFEST_URLS.prod;
      const entry = {
        id: "incReminder", defaultEnabled: false,
        url: new URL("../modules/incReminder.js", manifest).href,
      };
      return moduleEnabled(entry, prefs, legacy) ? settings?.incWebhookURL : "";
    }

    function webhook() {
      // Read the current switch and URL synchronously where supported, even
      // on a forced challenge before the first module or settings load.
      if (typeof GM_getValue === "function") {
        try {
          const prefs = GM_getValue(PREFS_KEY, {});
          if (Object.hasOwn(prefs, "incReminder")) {
            return prefs.incReminder === true ? GM_getValue(USER_SETTINGS_KEY, {}).incWebhookURL : "";
          }
          return configuredWebhook(
            GM_getValue(USER_SETTINGS_KEY, {}), prefs,
            GM_getValue(LEGACY_PREFS_KEY, {}), GM_getValue(ENV_KEY, DEFAULT_ENV)
          );
        } catch { /* Fall through to the cached settings or the async API. */ }
      }
      if (discordEnabled !== undefined) {
        return discordEnabled ? window.DS_USER_SETTINGS?.incWebhookURL : "";
      }
      // Async-only managers on a protected first load need just local storage.
      return Promise.all([
        GM.getValue(USER_SETTINGS_KEY, {}), GM.getValue(PREFS_KEY, {}),
        GM.getValue(LEGACY_PREFS_KEY, {}), GM.getValue(ENV_KEY, DEFAULT_ENV),
      ]).then(values => configuredWebhook(...values));
    }

    function failed() {
      // Never log a webhook URL or its token.
      const banner = document.getElementById("ds-botguard-banner");
      if (banner) banner.textContent += " Discord-Warnung konnte nicht zugestellt werden.";
      console.warn("[DS-Tools] Discord-Warnung konnte nicht zugestellt werden.");
    }

    function send(url) {
      url = String(url || "").trim();
      if (!url) return;
      const data = JSON.stringify({
        content: `⚠️ Bot-Schutz erkannt! DS-Tools gestoppt.\nWelt: ${getWorld()}\nSpieler: ${getPlayer()}\nZeit: ${new Date().toLocaleString("de-DE")}`,
        allowed_mentions: { parse: [] },
      });
      const headers = { "Content-Type": "application/json" };
      // The alert deliberately uses the native transport outside the module
      // cancellation queue. It never waits for the incoming-attack poll.
      if (typeof GM_xmlhttpRequest === "function") {
        try {
          GM_xmlhttpRequest({
            method: "POST", url, headers, data, timeout: 10000,
            onload: response => {
              if (response.status < 200 || response.status >= 300) failed();
            },
            onabort: failed, onerror: failed, ontimeout: failed,
          });
          return;
        } catch { /* No request started. Fall back to the browser. */ }
      }
      fetch(url, { method: "POST", headers, body: data, keepalive: true })
        .then(response => { if (!response.ok) failed(); }, failed);
    }

    return function notifyBotGuard() {
      if (attempted) return;
      attempted = true;
      try {
        const url = webhook();
        if (url?.then) url.then(send).catch(failed);
        else send(url);
      } catch {
        failed();
      }
    };
  }

  // --- Global stop helpers for modules ----------------------------------------
  const blocked = () => DS_BotGuard.isActive();

  function guardAction(fn) {
    if (blocked()) return false;
    try {
      fn();
      // The action itself can synchronously open the protection prompt.
      return !blocked();
    } catch (e) {
      console.error(e);
      return false;
    }
  }

  // Bind these only in the loader's eval scope. The game and the protection
  // dialog must retain their own timers, observers and network functions.
  const timeouts = new Set();
  const intervals = new Set();
  const frames = new Set();
  const observers = new Set();
  const pendingRequests = new Set();
  const controller = new AbortController();
  DS_BotGuard.onChange(active => {
    if (!active) return;
    controller.abort();
    for (const observer of observers) observer.disconnect();
    for (const id of timeouts) clearTimeout(id);
    timeouts.clear();
    for (const id of intervals) clearInterval(id);
    intervals.clear();
    for (const id of frames) cancelAnimationFrame(id);
    frames.clear();
    for (const cancel of pendingRequests) {
      try { cancel(); } catch {}
    }
    pendingRequests.clear();
  });

  function moduleTimeout(fn, ms, ...args) {
    if (blocked()) return;
    const id = setTimeout(() => {
      if (timeouts.delete(id) && !blocked()) fn(...args);
    }, ms);
    timeouts.add(id);
    return id;
  }

  function cancelTimeout(id) {
    if (timeouts.delete(id)) clearTimeout(id);
  }

  function moduleInterval(fn, ms, ...args) {
    if (blocked()) return;
    const id = setInterval(() => {
      if (!blocked()) fn(...args);
    }, ms);
    intervals.add(id);
    return id;
  }

  function cancelInterval(id) {
    if (intervals.delete(id)) clearInterval(id);
  }

  function moduleFrame(fn) {
    if (blocked()) return;
    const id = requestAnimationFrame(time => {
      if (frames.delete(id) && !blocked()) fn(time);
    });
    frames.add(id);
    return id;
  }

  function gateTimeout(fn, delayMs) {
    const id = moduleTimeout(() => guardAction(fn), delayMs);
    return () => cancelTimeout(id);
  }

  function gateInterval(fn, baseMs, { jitter, requireVisible = false } = {}) {
    const [min, max] = jitter || [0, 0];
    const ms = jitter ? baseMs + min + Math.floor(Math.random() * (max - min + 1)) : baseMs;
    const id = moduleInterval(() => {
      if (!requireVisible || !document.hidden) guardAction(fn);
    }, ms);
    return () => cancelInterval(id);
  }

  window.DSGuards = { gateInterval, gateTimeout, guardAction };

  class ModuleObserver extends MutationObserver {
    constructor(fn) {
      super((records, observer) => {
        if (!blocked()) fn(records, observer);
      });
    }

    observe(target, options) {
      if (blocked()) return;
      super.observe(target, options);
      observers.add(this);
    }

    disconnect() {
      observers.delete(this);
      super.disconnect();
    }
  }

  // Cancel even when a manager cannot abort the underlying transport. A late
  // callback from an interrupted request must not start another action.
  function guardedRequest(options) {
    if (blocked()) return options.onabort?.();
    let request;
    const cancel = () => {
      if (!pendingRequests.delete(cancel)) return;
      try { request?.abort?.(); } finally { options.onabort?.(); }
    };
    const guarded = { ...options };
    for (const name of ["onload", "onerror", "ontimeout", "onabort"]) {
      guarded[name] = response => {
        if (!blocked() && pendingRequests.delete(cancel)) options[name]?.(response);
      };
    }
    pendingRequests.add(cancel);
    try {
      request = GM_xmlhttpRequest(guarded);
      return request;
    } catch (error) {
      pendingRequests.delete(cancel);
      throw error;
    }
  }

  async function moduleFetch(url, options) {
    if (blocked()) throw new DOMException("Bot-Schutz", "AbortError");
    return fetch(url, { ...options, signal: controller.signal });
  }

  // The userscript sandbox and the game can expose different globals. Look
  // up both aliases outside evaluateModule, where the guarded bindings live.
  function pageJQuery() {
    const page = typeof unsafeWindow !== "undefined" ? unsafeWindow : null;
    return [
      page?.jQuery, page?.$, window.jQuery, window.$,
      typeof jQuery === "function" && jQuery,
      typeof $ === "function" && $,
    ].find(candidate => typeof candidate === "function" && candidate.fn?.jquery);
  }

  // Wait before installing any handlers. A half-initialized observer would
  // otherwise retain a missing alias for the rest of the page's lifetime.
  const needsJQuery = new Set([
    "datePicker.js", "confirmEnhancer.js", "massSupportFilter.js",
    "scavenger.calc.js", "scavenger.auto.js",
  ]);
  let jqueryReady;
  function waitForPageJQuery() {
    return jqueryReady ??= new Promise(resolve => {
      const deadline = Date.now() + 5000;
      const cancel = () => resolve(null);
      controller.signal.addEventListener("abort", cancel, { once: true });
      const poll = moduleInterval(() => {
        const jq = pageJQuery();
        if (!jq && Date.now() < deadline) return;
        cancelInterval(poll);
        controller.signal.removeEventListener("abort", cancel);
        resolve(jq);
      }, 50);
    });
  }

  // Use the page's jQuery for DOM operations. Track only requests initiated
  // by DS-Tools, leaving the game's requests and challenge callbacks alone.
  function moduleJQuery(jq) {
    if (typeof jq !== "function") return jq;
    const scoped = Object.setPrototypeOf((...args) => jq(...args), jq);
    for (const method of ["ajax", "get", "post", "getScript"]) {
      scoped[method] = (...args) => {
        if (blocked()) return jq.Deferred().promise();
        const wrap = fn => function (...params) {
          if (!blocked()) return fn.apply(this, params);
        };
        if (typeof args[0] === "object") {
          const settings = { ...args[0] };
          for (const key of ["success", "error", "complete"]) {
            if (typeof settings[key] === "function") settings[key] = wrap(settings[key]);
          }
          args[0] = settings;
        } else {
          args = args.map(arg => typeof arg === "function" ? wrap(arg) : arg);
        }
        const xhr = jq[method](...args);
        if (!xhr?.abort || !xhr.always) return xhr;
        const cancel = () => xhr.abort();
        pendingRequests.add(cancel);
        xhr.always(() => pendingRequests.delete(cancel));
        return xhr;
      };
    }
    return scoped;
  }

  async function evaluateModule(code, url) {
    let jq = pageJQuery();
    if (!jq && needsJQuery.has(fileNameFromUrl(url))) {
      jq = await waitForPageJQuery();
      if (blocked()) return;
      if (!jq) {
        log.warn("jQuery nicht verfügbar, Modul übersprungen", url);
        return;
      }
    }
    const setTimeout = moduleTimeout, clearTimeout = cancelTimeout;
    const setInterval = moduleInterval, clearInterval = cancelInterval;
    const requestAnimationFrame = moduleFrame;
    const MutationObserver = ModuleObserver;
    const GM_xmlhttpRequest = guardedRequest;
    const fetch = moduleFetch;
    const jQuery = moduleJQuery(jq);
    const $ = jQuery;
    // eslint-disable-next-line no-eval
    eval(code + "\n//# sourceURL=" + url);
  }

  /** ---------------------------------------
   *  Utils / Logging
   *  --------------------------------------*/
  const LOG_NS = "[DS-Tools]";
  const log = {
    info: (...a) => console.info(LOG_NS, ...a),
    warn: (...a) => console.warn(LOG_NS, ...a),
    error: (...a) => console.error(LOG_NS, ...a),
  };

  const toArray = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const isString = (v) => typeof v === "string";

  const cacheBust = (url) => {
    const nowMin = Math.floor(
      Date.now() / (CONFIG.cacheBustIntervalSec * 1000)
    );
    return url + (url.includes("?") ? "&" : "?") + "_cb=" + nowMin;
  };

  function deepFreeze(o) {
    Object.freeze(o);
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (v && typeof v === "object" && !Object.isFrozen(v)) deepFreeze(v);
    }
    return o;
  }

  /** ---------------------------------------
   *  Preferences (per module id, fallback to url)
   *  --------------------------------------*/
  async function loadUserSettings() {
    return await GM.getValue(USER_SETTINGS_KEY, {});
  }

  async function saveUserSettings(obj) {
    await GM.setValue(USER_SETTINGS_KEY, obj || {});
  }

  window.DS_USER_SETTINGS = {}; // wird nach bootstrap() gefüllt

  async function savePrefs(p) {
    await GM.setValue(PREFS_KEY, p);
  }

  // A setting describes a feature. The manifest still routes each of its files
  // to the right screen and supplies the defaults for legacy preferences.
  const featureGroups = {
    confirmEnhancerMap: {
      screen: "commands",
      includes: ["toggleButtonMap", "datePickerMap"],
      modes: [
        { label: "Bestätigungsfenster", scripts: [],
          desc: "Wähle auf der Karte oder am Versammlungsplatz eine Ankunftszeit. Das Fenster zeigt laufende Befehle und einen Countdown. Den automatischen Versand kannst du pro Befehl einschalten." },
        { label: "DS-Ultimate · Zeit übernehmen", scripts: ["timingSaver"],
          desc: "Übernimmt beim Öffnen eines Befehls aus DS-Ultimate die Ankunftszeit ins Bestätigungsfenster. Du entscheidest über den Versand." },
        { label: "Auto-Sender · Versandlinks", scripts: ["autoSender"],
          desc: "Öffnet bei vorbereiteten Versandlinks die Bestätigung am Versammlungsplatz und sendet zum eingestellten Zeitpunkt." },
        { label: "Auto-Sender · DS-Ultimate", scripts: ["autoSender", "timingSaver", "ultimateAutoSender"],
          desc: "Öffnet fällige Befehle aus DS-Ultimate, übernimmt die Ankunftszeit und sendet sie über den Versammlungsplatz." },
        { label: "Auto-Sender · TwForge", scripts: ["autoSender", "twForgeAutoSender"],
          desc: "Öffnet fällige Befehle aus TwForge, übernimmt Einheiten und Ankunftszeit und sendet sie über den Versammlungsplatz." },
        { label: "Auto-Sender · Beide Planer", scripts: ["autoSender", "timingSaver", "ultimateAutoSender", "twForgeAutoSender"],
          desc: "Übernimmt fällige Befehle aus DS-Ultimate und TwForge und sendet sie über den Versammlungsplatz zur geplanten Zeit." },
      ],
    },
    calcScavenge: {
      modes: [
        { label: "Nur Rechner", scripts: [],
          desc: "Verteilt die ausgewählten Einheiten auf freie Raubzüge. Du startest die Raubzüge selbst." },
        { label: "Rechner mit Auto-Raubzug", scripts: ["autoScavenge"],
          desc: "Berechnet die Verteilung und startet freie Raubzüge automatisch. Die Automatik lässt sich am Versammlungsplatz ein- und ausschalten." },
      ],
    },
    resBalancer: { includes: ["resBalancerMenu"] },
  };

  function featureScripts(feature) {
    return [feature.id, ...feature.includes, ...(feature.mode?.scripts || [])];
  }

  function modeKey(mode) {
    return mode.scripts.join("+");
  }

  function activeScripts(features) {
    return new Set(features.filter(feature => feature.enabled).flatMap(featureScripts));
  }

  function moduleEnabled(entry, prefs, legacy) {
    if (!entry) return false;
    if (Object.hasOwn(prefs, entry.id)) return prefs[entry.id] === true;
    if (Object.hasOwn(legacy, entry.url)) return legacy[entry.url] !== false;
    return entry.defaultEnabled;
  }

  async function readFeatures() {
    const [prefs, legacy] = await Promise.all([
      GM.getValue(PREFS_KEY, {}), GM.getValue(LEGACY_PREFS_KEY, {}),
    ]);
    const entries = new Map();
    for (const [screen, list] of Object.entries(window.__DS_FLAT_MODULES__)) {
      for (const entry of list) {
        if (!entries.has(entry.id)) entries.set(entry.id, { ...entry, screen });
      }
    }

    const enabled = id => moduleEnabled(entries.get(id), prefs, legacy);
    if (entries.has("incReminder")) discordEnabled = enabled("incReminder");
    const bundled = new Set();
    for (const [id, group] of Object.entries(featureGroups)) {
      if (!entries.has(id)) continue;
      for (const member of group.includes || []) bundled.add(member);
      for (const mode of group.modes || []) {
        for (const member of mode.scripts) bundled.add(member);
      }
    }

    const features = [];
    for (const entry of entries.values()) {
      if (bundled.has(entry.id)) continue;
      const group = featureGroups[entry.id];
      const modes = group?.modes || [];
      // Choose the most specific complete mode. A planner on its own must
      // never turn a previously disabled rally-point sender on.
      const on = enabled(entry.id);
      const remembered = window.DS_USER_SETTINGS.inactiveModes?.[entry.id];
      const mode = (!on && modes.find(option => modeKey(option) === remembered)) ||
        modes.findLast(option => option.scripts.every(enabled));
      features.push({
        ...entry, screen: group?.screen || entry.screen, enabled: on,
        includes: group?.includes || [], modes, mode,
      });
    }
    return { features, entries, legacy, prefs };
  }

  /** ---------------------------------------
   *  Menu injection + routing helpers
   *  --------------------------------------*/
  function getVillageIdFallback() {
    const qp = new URL(location.href).searchParams;
    const v = qp.get("village");
    if (v) return v;
    // fallback: sniff a link that contains ?village=
    const a = document.querySelector('a[href*="screen=overview_villages"]');
    if (!a) return null;
    try {
      return new URL(a.href, location.origin).searchParams.get("village");
    } catch {
      return null;
    }
  }
  function dsToolsUrl() {
    const v = getVillageIdFallback() || "";
    const u = new URL(location.origin + "/game.php");
    if (v) u.searchParams.set("village", v);
    u.searchParams.set("screen", "dstools"); // our dedicated settings “screen”
    return u.toString();
  }

  function injectTopbarLink() {
    try {
      const row = document.querySelector("#menu_row");
      if (!row || row.querySelector("td[data-ds-tools]")) return;

      const td = document.createElement("td");
      td.className = "menu-item";
      td.setAttribute("data-ds-tools", "1");
      td.innerHTML = `
      <a href="${dsToolsUrl()}">
        <span class="icon header settings"></span>
        DS-Tools
      </a>
    `;

      const children = Array.from(row.children);
      const settingsTd = children.find(
        (el) => el.matches(".menu-item") && /screen=settings/.test(el.innerHTML)
      );
      const lastSide = [...children]
        .reverse()
        .find((el) => el.matches(".menu-side"));

      if (lastSide) {
        row.insertBefore(td, lastSide); // keep loader cell on the far right
      } else if (settingsTd && settingsTd.nextSibling) {
        row.insertBefore(td, settingsTd.nextSibling);
      } else {
        row.appendChild(td);
      }
    } catch {}
  }

  function isDsToolsSettingsScreen(ctx) {
    return ctx.screen === "dstools";
  }

  // Returns: { [screen]: Array<NormalizedEntry> }
  function flattenModules(mods) {
    const out = {};
    const push = (screen, raw) => {
      const entry = normalizeModuleEntry(raw);
      if (!entry) return;
      out[screen] ||= [];
      // de-dup by id (preferred) then by url
      const exists = out[screen].some(
        (e) => e.id === entry.id || e.url === entry.url
      );
      if (!exists) out[screen].push(entry);
    };

    for (const [screen, val] of Object.entries(mods || {})) {
      if (
        typeof val === "string" ||
        (val && typeof val === "object" && !Array.isArray(val) && "url" in val)
      ) {
        push(screen, val);
        continue;
      }
      if (Array.isArray(val)) {
        val.forEach((v) => push(screen, v));
        continue;
      }
      if (val && typeof val === "object") {
        // nested map (e.g. market: { resource_balancer: ..., default: ... })
        for (const sub of Object.values(val)) {
          if (Array.isArray(sub)) sub.forEach((v) => push(screen, v));
          else push(screen, sub);
        }
      }
    }
    return out;
  }

  /** ---------------------------------------
   *  Kontext & Routing
   *  --------------------------------------*/
  function getContext() {
    const url = new URL(location.href);
    const screen = url.searchParams.get("screen") || "";
    const mode = url.searchParams.get("mode") || "";
    return { url, host: url.hostname, path: url.pathname, screen, mode };
  }

  async function resolveModuleUrls(ctx) {
    if (isDsToolsSettingsScreen(ctx)) return [];
    const modules = window.modules || {};
    const { features } = await readFeatures();
    const active = activeScripts(features);
    let route = modules[ctx.screen];

    if (ctx.host.endsWith("ds-ultimate.de") &&
        /^\/tools\/attackPlanner\/\d+\/edit\/[A-Za-z0-9_-]+/.test(ctx.path)) {
      route = modules.attackPlannerEdit;
    } else if (ctx.host.endsWith("twforge.net") &&
               /^\/worlds\/[^/]+\/planner\/plans\/\d+/.test(ctx.path)) {
      route = modules.attackPlannerTwForge;
    } else if (ctx.screen === "market" && modules.market) {
      const market = modules.market;
      route = [...toArray(market.global), ...toArray(market[ctx.mode] || market.default)];
    } else if (ctx.screen === "ally" && ctx.mode === "members") {
      const stats = toArray(modules.info_ally).filter(entry => entry.id === "tribeStats");
      route = [...toArray(modules.ally), ...stats];
    }

    return [...toArray(route), ...toArray(modules.global)]
      .map(normalizeModuleEntry)
      .filter(entry => entry && active.has(entry.id))
      .filter(entry => entry.id !== "massSupporter" || ctx.mode === "call")
      .map(entry => entry.url);
  }

  /** ---------------------------------------
   *  Loader (idempotent)
   *  --------------------------------------*/
  class ModuleLoader {
    constructor() {
      this._concurrency = 4;
      this._queue = [];
      this._active = 0;
      this._loaded = new Set(); // idempotenz
    }

    loadAll(urls) {
      // nur Strings & noch nicht geladene
      urls = urls.filter(
        (u) =>
          isString(u) && !this._loaded.has(u) && (this._loaded.add(u), true)
      );

      return new Promise((resolve) => {
        if (!urls.length) {
          log.info("Keine (neuen) Module für diesen Kontext.");
          return resolve();
        }
        let completed = 0;
        const total = urls.length;

        const next = () => {
          if (blocked()) {
            this._queue.length = 0;
            return resolve();
          }
          if (!this._queue.length && this._active === 0) return resolve();
          while (this._active < this._concurrency && this._queue.length && !blocked()) {
            const job = this._queue.shift();
            this._active++;
            job().finally(() => {
              this._active--;
              completed++;
              log.info(`Module geladen/versucht: ${completed}/${total}`);
              next();
            });
          }
        };

        // Jobs anlegen
        urls.forEach((u) => this._queue.push(() => this._fetchAndEval(u)));
        next();
      });
    }

    _fetchAndEval(url, attempt = 1) {
      const MAX_ATTEMPTS = 2;
      const urlWithCb = cacheBust(url);

      return new Promise((resolve) => {
        guardedRequest({
          method: "GET",
          url: urlWithCb,
          timeout: 15000,
          onabort: () => resolve(),
          onload: async (res) => {
            try {
              await evaluateModule(res.responseText, url);
            } catch (e) {
              log.error("Fehler beim Ausführen des Moduls:", url, e);
            } finally {
              resolve();
            }
          },
          onerror: (err) => {
            if (attempt < MAX_ATTEMPTS) {
              log.warn(
                `Fehler beim Laden (Versuch ${attempt}) -> Retry:`,
                url,
                err
              );
              resolve(this._fetchAndEval(url, attempt + 1));
            } else {
              log.error(
                "Fehler beim Laden des Moduls (abgebrochen):",
                url,
                err
              );
              resolve();
            }
          },
          ontimeout: () => {
            if (attempt < MAX_ATTEMPTS) {
              log.warn(`Timeout (Versuch ${attempt}) -> Retry:`, url);
              resolve(this._fetchAndEval(url, attempt + 1));
            } else {
              log.error("Timeout beim Laden des Moduls (abgebrochen):", url);
              resolve();
            }
          },
        });
      });
    }
  }

  /** ---------------------------------------
   *  Module metadata + IDs
   *  --------------------------------------*/

  // --- Title helpers ----------------------------------------------------------
  function fileNameFromUrl(u) {
    try {
      return (u.split("?")[0] || "").split("/").pop() || u;
    } catch {
      return u;
    }
  }
  function defaultIdFromUrl(u) {
    return fileNameFromUrl(u).replace(/\.[a-z0-9]+$/i, "");
  }
  function prettyFromId(id) {
    // drop common prefixes
    let s = id.replace(/^(dsu(?:ltimate)?|ds|tw)/i, "");
    // split camelCase and dashes/underscores
    s = s
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[-_]+/g, " ")
      .trim();
    // compact multiple spaces
    s = s.replace(/\s{2,}/g, " ");
    // capitalize
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function defaultTitleFromUrl(u) {
    return prettyFromId(defaultIdFromUrl(u));
  }
  function sanitizeTitle(maybeTitle, url) {
    // If a title accidentally contains a URL/host, ignore it and derive from filename
    if (!maybeTitle || /^(?:[a-z]+:)?\/\//i.test(maybeTitle)) {
      return defaultTitleFromUrl(url);
    }
    return maybeTitle;
  }

  function normalizeModuleEntry(v) {
    if (!v) return null;

    // helper: explicit boolean with backward compat
    const normalizeDefaultEnabled = (obj) =>
      obj && Object.prototype.hasOwnProperty.call(obj, "defaultEnabled")
        ? !!obj.defaultEnabled
        : true;

    const normalizeCompliance = (obj) => {
      const raw =
        obj && obj.compliance ? String(obj.compliance).toLowerCase() : "legal";
      return raw === "illegal" ? "illegal" : "legal";
    };

    if (typeof v === "string") {
      const url = v;
      return {
        url,
        id: defaultIdFromUrl(url),
        title: defaultTitleFromUrl(url),
        desc: "",
        defaultEnabled: true,
        compliance: "legal",
      };
    }

    if (typeof v === "object" && typeof v.url === "string") {
      const url = v.url;
      const rawTitle = v.title || "";
      const title = sanitizeTitle(rawTitle, url);

      return {
        url,
        id: v.id || defaultIdFromUrl(url),
        title,
        desc: v.desc || "",
        defaultEnabled: normalizeDefaultEnabled(v),
        compliance: normalizeCompliance(v),
      };
    }

    return null;
  }

  /** ---------------------------------------
   *  Manifest & Bootstrap
   *  --------------------------------------*/
  async function getEnv() {
    try {
      const qp = new URL(location.href).searchParams;
      const forced = qp.get("dstools_env");
      if (forced) {
        await GM.setValue(ENV_KEY, forced);
        return forced;
      }
      return (await GM.getValue(ENV_KEY, DEFAULT_ENV)) || DEFAULT_ENV;
    } catch {
      return DEFAULT_ENV;
    }
  }

  function registerEnvMenu(current) {
    if (typeof GM_registerMenuCommand !== "function") return;
    ["prod", "dev"].forEach((env) => {
      GM_registerMenuCommand(
        `[DS-Tool-Collection] Environment: ${env}${
          env === current ? " ✓" : ""
        }`,
        async () => {
          if (blocked()) return;
          await GM.setValue(ENV_KEY, env);
          if (!blocked()) location.reload();
        }
      );
    });
  }

  function gmFetchText(url) {
    return new Promise((resolve, reject) => {
      guardedRequest({
        method: "GET",
        url,
        timeout: 15000,
        onabort: () => reject(new DOMException("Bot-Schutz", "AbortError")),
        onload: (r) => {
          if (r.status >= 400) reject(new Error("HTTP " + r.status));
          else resolve(r.responseText);
        },
        onerror: reject,
        ontimeout: () => reject(new Error("timeout")),
      });
    });
  }

  function modulesFromManifest(manifest) {
    if (manifest.modules) return manifest.modules;

    if (manifest.baseUrl && manifest.routes) {
      const base = manifest.baseUrl.replace(/\/$/, "");

      const mapVal = (key, val) => {
        if (Array.isArray(val)) return val.map((v) => mapVal(key, v));
        if (val && typeof val === "object") {
          return Object.fromEntries(
            Object.entries(val).map(([k, v]) => [k, mapVal(k, v)])
          );
        }
        if (typeof val === "string") {
          // Only prefix the actual module URL field
          if (key === "url") return base + "/" + val.replace(/^\//, "");
          return val; // titles/descriptions stay untouched
        }
        return val;
      };

      return mapVal(null, manifest.routes);
    }

    throw new Error("Ungültiges Manifest");
  }

  // Keep the existing top offset for the first panel. Stack subsequent panels below it.
  function appendPanel(panel) {
    let stack = document.getElementById("ds-panel-container");
    if (!stack) {
      stack = document.createElement("div");
      stack.id = "ds-panel-container";
      const top = panel.style.top || (panel.matches(".ds-auto-panel") ? "var(--ds-auto-top, 120px)" : "100px");
      Object.assign(stack.style, {
        position: "fixed", top, right: "20px", zIndex: "9999",
        display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "8px",
        maxHeight: `calc(100vh - ${top} - 10px)`, maxWidth: "calc(100vw - 30px)",
        overflow: "auto", padding: "4px",
      });
      document.body.appendChild(stack);
    }
    Object.assign(panel.style, { position: "static", flexShrink: "0" });
    stack.appendChild(panel);
  }

  async function bootstrap() {
    const env = await getEnv();
    if (blocked()) return;
    registerEnvMenu(env);
    window.DS_ENV = env;
    window.DS_IS_DEV = env === "dev";

    let modules = CONFIG.modules; // Fallback
    let assetsBase = "";
    let panelCssUrl;

    try {
      const manifestUrl = MANIFEST_URLS[env];
      const manifest = JSON.parse(await gmFetchText(cacheBust(manifestUrl)));
      if (blocked()) return;
      modules = modulesFromManifest(manifest);
      assetsBase = manifest.assetsBase || manifest.baseUrl || "";
      panelCssUrl = (manifest.baseUrl || assetsBase) + "/ui/autoPanels.css";
      log.info(`Manifest (${env}) geladen. DS_ASSETS_BASE=`, assetsBase);
    } catch (e) {
      if (blocked()) return;
      log.warn("Manifest laden fehlgeschlagen, nutze CONFIG.modules.", e);
    }

    // Expose
    window.DS_ASSETS_BASE = assetsBase;
    window.modules = deepFreeze(modules);
    window.__DS_FLAT_MODULES__ = flattenModules(modules);

    // Always add the topbar entry
    injectTopbarLink();
    window.DS_USER_SETTINGS = await loadUserSettings();
    if (blocked()) return;

    // Route: if DS-Tools screen, render and stop
    const ctx = getContext();
    if (isDsToolsSettingsScreen(ctx)) {
      await renderSettingsPage();
      return; // do NOT proceed to module loading
    }

    window.DSUI ||= {};
    window.DSUI.appendPanel = appendPanel;

    // Normal: load filtered modules
    window.loadModules = async function loadModules() {
      if (blocked()) return;
      const moduleUrls = await resolveModuleUrls(getContext());
      if (blocked() || !moduleUrls.length) return;
      const panelModule = /\/(scavenger\.auto|massScavenger|autoRecruit|farmAssistantAuto|babaFarmer|mapTravelRange)\.js(?:\?|$)/;
      if (moduleUrls.some(url => panelModule.test(url)) && !document.getElementById("ds-auto-styles")) {
        try {
          const style = document.createElement("style");
          style.id = "ds-auto-styles";
          style.textContent = await gmFetchText(cacheBust(panelCssUrl));
          if (blocked()) return;
          document.head.appendChild(style);
        } catch (e) {
          if (blocked()) return;
          log.warn("Auto-Panel CSS konnte nicht geladen werden", e);
        }
      }
      const loader = new ModuleLoader();
      loader.loadAll(moduleUrls);
    };

    // kick it off
    await window.loadModules();
  }

  function reloadWithCacheBust(param = "_ds_cb") {
    const u = new URL(location.href);
    // DO NOT touch the game's own `t` param
    u.searchParams.set(param, Date.now().toString());
    location.assign(u.toString());
  }

  const screenNames = {
    global: "Allgemein", commands: "Befehle und Angriffspläne", place: "Versammlungsplatz",
    map: "Karte", overview_villages: "Dorfübersicht", am_farm: "Farm-Assistent",
    train: "Rekrutierung", main: "Hauptgebäude", market: "Markt", report: "Berichte",
    info_village: "Dorfinformationen", info_player: "Spielerprofil", info_ally: "Stammesprofil",
  };

  async function renderSettingsPage() {
    const { features, entries, legacy, prefs } = await readFeatures();
    if (blocked()) return;
    const container = document.querySelector("#content_value") || document.body;
    const wrap = document.createElement("div");
    wrap.id = "ds-tools-settings";
    wrap.innerHTML = `
      <style>
        #ds-tools-settings { --border: #c9ab7b; color: #382407; }
        #ds-tools-settings h2 { margin: 0 0 6px; }
        #ds-tools-settings .ds-intro { margin: 0 0 14px; }
        #ds-tools-table { width: 100%; border-spacing: 0 2px; }
        #ds-tools-table th { text-align: left; padding: 6px 9px; font-size: 14px; background-color: #dfc28e; }
        #ds-tools-table td { vertical-align: top; padding: 8px; background-color: #faf1dc; }
        #ds-tools-table td:first-child { width: 1%; }
        #ds-tools-table input { margin: 2px 0 0 2px; cursor: pointer; }
        #ds-tools-table label { cursor: pointer; font-weight: bold; }
        #ds-tools-table select { margin: 7px 0 1px; max-width: 100%; padding: 3px; }
        #ds-tools-table .ds-description { margin-top: 4px; line-height: 1.4; color: #504333; }
        #ds-tools-table .ds-badge { margin-left: 8px; padding: 1px 6px; border-radius: 4px; color: white; font-size: 11px; background: #28603b; }
        #ds-tools-table .ds-badge[data-risk="illegal"] { background: #932d24; }
        #ds-tools-table details { color: #62513a; font-size: 11px; }
        #ds-tools-table details:not([open]) { float: right; margin-left: 8px; }
        #ds-tools-table details[open] { margin-bottom: 6px; }
        #ds-tools-table summary { cursor: pointer; width: fit-content; }
        #ds-tools-table code { display: block; white-space: pre-line; overflow-wrap: anywhere; }
        #ds-webhook { margin-top: 8px; }
        #ds-setting-incWebhookURL { width: 100%; max-width: 460px; box-sizing: border-box; }
        #ds-tools-settings .ds-actions {
          position: sticky; bottom: 4px; z-index: 1; display: flex; align-items: center;
          flex-wrap: wrap; gap: 8px; padding: 9px; background: #f4e4bc; border: 1px solid var(--border);
        }
        #ds-tools-save { margin-right: auto; }
      </style>
      <h2>DS-Tools · Module verwalten</h2>
      <p class="ds-intro">Aktiviere die gewünschten Funktionen und wähle bei Bedarf einen Modus. DS-Tools lädt alle benötigten Bestandteile gemeinsam.</p>
      <table class="vis" id="ds-tools-table"><tbody id="ds-tools-rows"></tbody></table>
      <div class="ds-actions">
        <button class="btn" id="ds-tools-save" type="button">Speichern</button>
        <span id="ds-tools-status" role="status"></span>
        <button class="btn" id="ds-tools-enable-all" type="button">Alle aktivieren</button>
        <button class="btn" id="ds-tools-disable-all" type="button">Alle deaktivieren</button>
      </div>
    `;
    const tbody = wrap.querySelector("#ds-tools-rows");
    const status = wrap.querySelector("#ds-tools-status");
    const controls = [];
    const screens = new Set([...Object.keys(screenNames), ...features.map(feature => feature.screen)]);

    for (const screen of screens) {
      const group = features.filter(feature => feature.screen === screen);
      if (!group.length) continue;
      const heading = document.createElement("th");
      heading.colSpan = 2;
      heading.textContent = screenNames[screen] || screen;
      tbody.insertRow().append(heading);
      for (const feature of group) {
        const row = tbody.insertRow();
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.id = "m_" + feature.id;
        checkbox.dataset.id = feature.id;
        checkbox.checked = feature.enabled;
        row.insertCell().append(checkbox);
        const cell = row.insertCell();
        cell.innerHTML = `
          <details><summary>Details</summary><code></code></details>
          <label></label><span class="ds-badge"></span>
          <div class="ds-description"></div>
        `;
        const label = cell.querySelector("label");
        label.htmlFor = checkbox.id;
        label.textContent = feature.title;
        const description = cell.querySelector(".ds-description");
        description.id = checkbox.id + "_description";
        checkbox.setAttribute("aria-describedby", description.id);
        const badge = cell.querySelector(".ds-badge");
        const files = cell.querySelector("code");
        let select;
        if (feature.modes.length) {
          select = document.createElement("select");
          select.setAttribute("aria-label", "Modus für " + feature.title);
          select.setAttribute("aria-describedby", description.id);
          for (const mode of feature.modes) select.add(new Option(mode.label));
          select.selectedIndex = feature.modes.indexOf(feature.mode);
          description.before(document.createElement("br"), select);
          select.addEventListener("change", update);
        }
        if (feature.id === "incReminder") {
          const field = document.createElement("div");
          field.id = "ds-webhook";
          field.innerHTML = `<label for="ds-setting-incWebhookURL">Discord-Webhook-URL</label><br>
            <input id="ds-setting-incWebhookURL" type="text" class="input" autocomplete="off">
            <div class="ds-description">Bei aktiviertem Modul geht die Bot-Schutz-Warnung sofort an diesen Webhook. DS-Tools stoppt auch ohne Discord.</div>`;
          field.querySelector("input").value = window.DS_USER_SETTINGS.incWebhookURL || "";
          description.after(field);
        }

        function update() {
          feature.enabled = checkbox.checked;
          if (select) {
            select.disabled = !feature.enabled;
            feature.mode = feature.modes[select.selectedIndex];
          }
          const included = featureScripts(feature).map(id => entries.get(id)).filter(Boolean);
          const risk = included.some(entry => entry.compliance === "illegal") ? "illegal" : "legal";
          badge.dataset.risk = risk;
          badge.textContent = risk;
          description.textContent = feature.mode?.desc || feature.desc;
          files.textContent = included.map(entry => entry.url.split("?")[0]).join("\n");
        }
        checkbox.addEventListener("change", update);
        controls.push({ checkbox, update });
        update();
      }
    }
    container.replaceChildren(wrap);

    function setAll(enabled) {
      for (const { checkbox, update } of controls) {
        checkbox.checked = enabled;
        update();
      }
      status.textContent = enabled ? "Alle aktiviert (noch nicht gespeichert)" : "Alle deaktiviert (noch nicht gespeichert)";
    }
    wrap.querySelector("#ds-tools-enable-all").onclick = () => setAll(true);
    wrap.querySelector("#ds-tools-disable-all").onclick = () => setAll(false);
    wrap.querySelector("#ds-tools-save").onclick = async () => {
      if (blocked()) return;
      for (const { update } of controls) update();
      const active = activeScripts(features);
      const next = { ...prefs };
      for (const entry of entries.values()) {
        const fallback = Object.hasOwn(legacy, entry.url) ? legacy[entry.url] !== false : entry.defaultEnabled;
        if (active.has(entry.id) === fallback) delete next[entry.id];
        else next[entry.id] = active.has(entry.id);
      }
      // Remember the selected mode separately while every script in a group is off.
      const userSettings = { ...window.DS_USER_SETTINGS };
      const inactiveModes = { ...userSettings.inactiveModes };
      for (const feature of features) {
        if (!feature.mode) continue;
        if (feature.enabled || !feature.mode.scripts.length) delete inactiveModes[feature.id];
        else inactiveModes[feature.id] = modeKey(feature.mode);
      }
      if (Object.keys(inactiveModes).length) userSettings.inactiveModes = inactiveModes;
      else delete userSettings.inactiveModes;
      const webhook = wrap.querySelector("#ds-setting-incWebhookURL");
      if (webhook) userSettings.incWebhookURL = webhook.value.trim();
      try {
        await saveUserSettings(userSettings);
        if (blocked()) return;
        await savePrefs(next);
        if (blocked()) return;
        window.DS_USER_SETTINGS = userSettings;
      } catch (error) {
        log.warn("Speichern fehlgeschlagen", error);
        status.textContent = "Speichern fehlgeschlagen. Bitte erneut versuchen.";
        return;
      }
      status.textContent = "Gespeichert. Lade Seite neu …";
      reloadWithCacheBust();
    };
  }

  // Don't race a protection signal already stored by another world or planner.
  DS_BotGuard.ready.then(() => {
    if (blocked()) return;
    window.__DS_BOOTSTRAPPED__ = true;
    bootstrap();
  });
})();



