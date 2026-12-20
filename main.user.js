// ==UserScript==
// @name         SpeckMichs Die Stämme Tool Collection
// @namespace    https://github.com/EmoteBot6
// @version      3.6.0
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
// @grant        GM.addValueChangeListener
// @grant        GM_openInTab
// @grant        GM_registerMenuCommand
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

  // --- Global BotGuard (top-level hard stop) -----------------------------------
  const DS_BotGuard = (() => {
    const D = document;

    const SELECTORS = [
      ".bot-protection-row",
      ".bot-protection-blur",
      "#content_value .captcha",
    ];

    const isVisible = (el) =>
      !!el &&
      (el.offsetParent !== null || el.getBoundingClientRect().height > 0);
    const anyVisible = () => {
      for (const sel of SELECTORS) {
        const nodes = D.querySelectorAll(sel);
        for (const n of nodes) if (isVisible(n)) return true;
      }
      return false;
    };

    // cross-tab state
    const LS_KEY = "ds_tools_bot_active";
    const LS_STAMP = "ds_tools_bot_stamp";
    let bc = null;
    try {
      bc = new BroadcastChannel("ds-tools-botguard");
    } catch {}

    // initial state (prefer persisted)
    let active = false;
    try {
      active = JSON.parse(localStorage.getItem(LS_KEY) || "false");
    } catch {}
    if (!active) active = anyVisible();

    const listeners = new Set();

    function broadcast(next) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(!!next));
        localStorage.setItem(LS_STAMP, String(Date.now())); // force storage event
      } catch {}
      if (bc)
        try {
          bc.postMessage({ type: "botguard", active: !!next });
        } catch {}
    }

    function emit(next) {
      if (next === active) return;
      active = next;
      broadcast(active);
      for (const fn of listeners) {
        try {
          fn(active);
        } catch {}
      }
      // intentionally silent: avoid console noise on BotGuard state flips
    }

    // Observe DOM for appearing/disappearing protection
    let t = 0;
    const mo = new MutationObserver(() => {
      const now = performance.now();
      if (now - t < 100) return; // throttled
      t = now;
      emit(anyVisible());
    });
    mo.observe(D.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
    });

    // React to other tabs
    window.addEventListener("storage", (e) => {
      if (e.key === LS_KEY || e.key === LS_STAMP) {
        const val = JSON.parse(localStorage.getItem(LS_KEY) || "false");
        if (val !== active) emit(!!val);
      }
    });
    if (bc)
      bc.onmessage = (e) => {
        if (e?.data?.type === "botguard") emit(!!e.data.active);
      };

    // Optional banner
    function mountBanner() {
      if (D.getElementById("ds-botguard-banner")) return;
      const div = D.createElement("div");
      div.id = "ds-botguard-banner";
      div.style.cssText =
        "position:fixed;left:12px;bottom:12px;z-index:99999;padding:8px 10px;border-radius:10px;background:#b91c1c;color:#fff;font:12px/1.35 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.25)";
      div.textContent =
        "Bot-Schutz aktiv – DS-Tools pausiert. Bitte Prüfung abschließen.";
      D.body.appendChild(div);
    }
    function unmountBanner() {
      const el = D.getElementById("ds-botguard-banner");
      if (el) el.remove();
    }
    if (active) mountBanner();

    return {
      isActive: () => active,
      onChange: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      mountBanner,
      unmountBanner,
    };
  })();

  // Expose for modules / external helpers
  window.DS_BotGuard = DS_BotGuard;

  // --- BotGuard -> Discord notification (safe even while BotGuard is active) ---
  (function setupBotGuardDiscordNotifier() {
    // prevent double-install (e.g. if a separate module also exists)
    if (window.__DS_BOTGUARD_NOTIFIER_INSTALLED__) return;
    window.__DS_BOTGUARD_NOTIFIER_INSTALLED__ = true;

    const USER_SETTINGS_KEY = "dsToolsUserSettings";
    let sentThisPage = false;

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

    async function getWebhookUrl() {
      try {
        // prefer loaded settings if available, otherwise read directly from storage
        const fromWindow =
          window.DS_USER_SETTINGS && window.DS_USER_SETTINGS.incWebhookURL
            ? String(window.DS_USER_SETTINGS.incWebhookURL).trim()
            : "";
        if (fromWindow) return fromWindow;

        if (typeof GM === "undefined" || typeof GM.getValue !== "function")
          return "";
        const s = await GM.getValue(USER_SETTINGS_KEY, {});
        return s && s.incWebhookURL ? String(s.incWebhookURL).trim() : "";
      } catch {
        return "";
      }
    }

    function hasAlreadyNotified() {
      if (sentThisPage) return true;
      if (window.__DS_BOTGUARD_NOTIFIED__) return true;
      return false;
    }

    function markNotified() {
      sentThisPage = true;
      window.__DS_BOTGUARD_NOTIFIED__ = true;
    }

    async function notifyBotGuard() {
      if (hasAlreadyNotified()) return;

      const webhook = await getWebhookUrl();
      if (!webhook) return;

      markNotified();

      const payload = {
        content: `\u26a0\ufe0f Bot-Schutz erkannt!\nWorld: ${getWorld()}\nSpieler: ${getPlayer()}\nZeit: ${new Date().toLocaleString(
          "de-DE"
        )}`,
      };

      // GM_xmlhttpRequest is safer in userscripts (CORS), but fetch works for Discord webhooks too.
      try {
        if (typeof GM_xmlhttpRequest === "function") {
          GM_xmlhttpRequest({
            method: "POST",
            url: webhook,
            headers: { "Content-Type": "application/json" },
            data: JSON.stringify(payload),
          });
          return;
        }
      } catch {}

      try {
        fetch(webhook, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }).catch(() => {});
      } catch {}
    }

    // fire immediately if we loaded while BotGuard is already on
    if (DS_BotGuard.isActive()) notifyBotGuard();
    DS_BotGuard.onChange((active) => {
      if (active) notifyBotGuard();
    });
  })();

  // --- Global pause helpers for modules ---------------------------------------
  window.DSGuards = (() => {
    const timers = new Set(); // track active timers for cleanup

    function nowPlusJitter(ms, jitterRange) {
      if (!jitterRange) return ms;
      const [minJ, maxJ] = jitterRange;
      const j = Math.floor(Math.random() * (maxJ - minJ + 1)) + minJ;
      return ms + j;
    }

    function guardAction(fn) {
      if (DS_BotGuard?.isActive()) return false;
      try {
        fn();
        return true;
      } catch (e) {
        console.error(e);
        return false;
      }
    }

    function gateInterval(
      fn,
      baseMs,
      { jitter = null, requireVisible = false } = {}
    ) {
      let id = null;

      const start = () => {
        if (id) return;
        const tick = () => {
          if (DS_BotGuard?.isActive()) return; // paused
          if (requireVisible && document.hidden) return; // optional niceness
          try {
            fn();
          } catch (e) {
            console.error(e);
          }
        };
        id = setInterval(tick, nowPlusJitter(baseMs, jitter));
        timers.add(id);
      };

      const stop = () => {
        if (!id) return;
        clearInterval(id);
        timers.delete(id);
        id = null;
      };

      const ensure = (active) => (active ? stop() : start());
      ensure(DS_BotGuard?.isActive());
      const unsubscribe = DS_BotGuard.onChange(ensure);
      const onVisibilityChange = () => {
        if (document.hidden) stop();
        else if (!DS_BotGuard?.isActive()) start();
      };
      if (requireVisible) document.addEventListener("visibilitychange", onVisibilityChange);

      return () => {
        unsubscribe();
        document.removeEventListener("visibilitychange", onVisibilityChange);
        stop();
      };
    }

    function gateTimeout(fn, delayMs) {
      // schedules once; if Bot-Schutz is active when due, it silently skips
      const id = setTimeout(() => {
        timers.delete(id);
        if (DS_BotGuard?.isActive()) return;
        try {
          fn();
        } catch (e) {
          console.error(e);
        }
      }, delayMs);
      timers.add(id);
      return () => {
        clearTimeout(id);
        timers.delete(id);
      };
    }

    // When Bot-Schutz flips on: clear all pending timeouts (and intervals via onChange)
    DS_BotGuard?.onChange((active) => {
      if (!active) return;
      for (const t of Array.from(timers)) {
        clearTimeout(t);
        clearInterval(t);
        timers.delete(t);
      }
    });

    return { gateInterval, gateTimeout, guardAction };
  })();

  /** ---------------------------------------
   *  Environments & Manifest
   *  --------------------------------------*/
  const ENV_KEY = "dsToolsEnv";
  const DEFAULT_ENV = "prod";
  const MANIFEST_URLS = {
    prod: "https://raw.githubusercontent.com/EmoteBot6/DieStaemmeScripts/master/config/manifest.prod.json",
    dev: "http://localhost:8123/config/manifest.dev.json",
  };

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
  const PREFS_KEY = "dsToolsModulePrefsV2"; // { [id:string]: boolean } ; true = enabled, false = disabled, missing = defaultEnabled
  const USER_SETTINGS_KEY = "dsToolsUserSettings"; // freie Settings
  const LEGACY_PREFS_KEY = "dsToolsModulePrefs"; // old url-based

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

    const enabled = id => {
      const entry = entries.get(id);
      if (!entry) return false;
      if (Object.hasOwn(prefs, id)) return prefs[id] === true;
      if (Object.hasOwn(legacy, entry.url)) return legacy[entry.url] !== false;
      return entry.defaultEnabled;
    };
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
          if (!this._queue.length && this._active === 0) return resolve();
          while (this._active < this._concurrency && this._queue.length) {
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
        GM_xmlhttpRequest({
          method: "GET",
          url: urlWithCb,
          timeout: 15000,
          onload: (res) => {
            try {
              const code = res.responseText;
              // eslint-disable-next-line no-eval
              if (DS_BotGuard.isActive()) { return resolve(); // skip executing this module 
                }

              eval(code + "\n//# sourceURL=" + url);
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
          await GM.setValue(ENV_KEY, env);
          location.reload();
        }
      );
    });
  }

  function gmFetchText(url) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        timeout: 15000,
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
    registerEnvMenu(env);
    window.DS_ENV = env;
    window.DS_IS_DEV = env === "dev";

    let modules = CONFIG.modules; // Fallback
    let assetsBase = "";
    let panelCssUrl;

    try {
      const manifestUrl = MANIFEST_URLS[env];
      const manifest = JSON.parse(await gmFetchText(cacheBust(manifestUrl)));
      modules = modulesFromManifest(manifest);
      assetsBase = manifest.assetsBase || manifest.baseUrl || "";
      panelCssUrl = (manifest.baseUrl || assetsBase) + "/ui/autoPanels.css";
      log.info(`Manifest (${env}) geladen. DS_ASSETS_BASE=`, assetsBase);
    } catch (e) {
      log.warn("Manifest laden fehlgeschlagen, nutze CONFIG.modules.", e);
    }

    // Expose
    window.DS_ASSETS_BASE = assetsBase;
    window.modules = deepFreeze(modules);
    window.__DS_FLAT_MODULES__ = flattenModules(modules);

    // Always add the topbar entry
    injectTopbarLink();
    window.DS_USER_SETTINGS = await loadUserSettings();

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
      const moduleUrls = await resolveModuleUrls(getContext()); // await (changed)
      if (!moduleUrls.length) return;
      const panelModule = /\/(scavenger\.auto|massScavenger|autoRecruit|farmAssistantAuto|babaFarmer|mapTravelRange)\.js(?:\?|$)/;
      if (moduleUrls.some(url => panelModule.test(url)) && !document.getElementById("ds-auto-styles")) {
        try {
          const style = document.createElement("style");
          style.id = "ds-auto-styles";
          style.textContent = await gmFetchText(cacheBust(panelCssUrl));
          document.head.appendChild(style);
        } catch (e) {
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
            <div class="ds-description">Eine eingetragene URL erhält auch Meldungen zum Bot-Schutz, selbst wenn Angriffsmeldungen deaktiviert sind.</div>`;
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
        await savePrefs(next);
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

  // Start (gated by BotGuard)
  (function startOnce() {
    // Avoid running bootstrap twice if Bot-Schutz clears quickly
    if (window.__DS_BOOTSTRAPPED__) return;

    const run = async () => {
      if (window.__DS_BOOTSTRAPPED__) return;
      window.__DS_BOOTSTRAPPED__ = true;
      await bootstrap();
    };

    if (DS_BotGuard.isActive()) {
      DS_BotGuard.mountBanner();
      // Re-arm when protection disappears
      const off = DS_BotGuard.onChange((active) => {
        if (!active) {
          off();
          DS_BotGuard.unmountBanner();
          run();
        }
      });
      // Do nothing else while active.
    } else {
      run();
    }
  })();
})();



