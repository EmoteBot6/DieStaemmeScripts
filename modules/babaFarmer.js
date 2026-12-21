// ==UserScript Module==
// SpeckMichs Baba Farmer – Modulversion für DS-Tools (place-screen)

(function () {
  "use strict";

  // --- Kontext-Gate: nur normaler Versammlungsplatz, keine Scavenge-/Call-Ansicht ---
  const sp = new URL(location.href).searchParams;
  const screen = sp.get("screen") || "";
  const mode = sp.get("mode") || "";

  if (screen !== "place") return;
  if (mode === "scavenge" || mode === "scavenge_mass" || mode === "call")
    return;

  // --- Context-Gate ...

  // --- BOT-PROTECTION ---
  const { guardAction } = window.DSGuards || {};
  if (!guardAction) {
    console.warn("[BabaFarmer] DSGuards fehlen – Bot-Protection deaktiviert.");
  }

  // --- Hilfsfunktion: GM-XMLHttpRequest kompatibel holen ---
  const gmXhr =
    typeof GM_xmlhttpRequest === "function"
      ? GM_xmlhttpRequest
      : typeof GM !== "undefined" && typeof GM.xmlHttpRequest === "function"
      ? GM.xmlHttpRequest
      : null;

  if (!gmXhr) {
    console.error(
      "[BabaFarmer] GM_xmlhttpRequest / GM.xmlHttpRequest nicht verfügbar – Modul beendet."
    );
    return;
  }

  const pending = new Map();
  function whileFarming(action) {
    if (!farmingEnabled || farmingInterval === null) return;
    if (guardAction) guardAction(action);
    else action();
  }

  // --- Minimal-Ersatz für waitForKeyElements (einmalig pro Selector) ---
  function waitForKeyElements(selector, handler) {
    pending.get(selector)?.disconnect();
    pending.delete(selector);
    const existing = document.querySelectorAll(selector);
    if (existing.length) {
      existing.forEach((el) => whileFarming(() => handler(el)));
      return;
    }

    const obs = new MutationObserver(() => {
      const elems = document.querySelectorAll(selector);
      if (!elems.length) return;
      obs.disconnect();
      pending.delete(selector);
      elems.forEach((el) => whileFarming(() => handler(el)));
    });

    pending.set(selector, obs);
    obs.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  // --- Original-Variablen / State (Keys unverändert gelassen) ---
  let unitsToSend = JSON.parse(localStorage.getItem("unitsToSend")) || {
    spear: 0,
    sword: 0,
    axe: 0,
    light: 0,
  };

  let radius = parseInt(localStorage.getItem("farmingRadius")) || 5;
  let farmingIntervalDelay =
    parseInt(localStorage.getItem("farmingDelay")) || 250;

  let farmingEnabled = JSON.parse(localStorage.getItem("farmingEnabled"));
  if (farmingEnabled === null) farmingEnabled = false;
  let farmingInterval = null;

  function getWorld() {
    const hostname = window.location.hostname;
    const subdomain = hostname.split(".")[0];
    return subdomain;
  }

  // Older userscripts can load the farmer before either scavenging module.
  function ensurePanelStack() {
    const ui = (window.DSUI ||= {});
    if (ui.appendPanel) return;
    let stack = document.getElementById("ds-panel-container");
    if (!stack) {
      stack = document.createElement("div");
      stack.id = "ds-panel-container";
      stack.style.cssText = `
        position:fixed;top:100px;right:20px;z-index:9999;display:flex;flex-direction:column;
        align-items:flex-end;gap:8px;max-height:calc(100vh - 110px);
        max-width:calc(100vw - 30px);overflow:auto;padding:4px;`;
      document.body.appendChild(stack);
    }
    ui.appendPanel = panel => {
      Object.assign(panel.style, { position: "static", flexShrink: "0" });
      stack.appendChild(panel);
    };
    const single = document.getElementById("dsu-auto-toggle");
    if (single && !stack.contains(single)) ui.appendPanel(single);
  }

  function createUnitsInputPanel() {
    const container = document.createElement("div");
    container.id = "dsu-baba-settings";
    container.className = "ds-auto-panel";
    container.appendChild(createToggleButton());

    const title = document.createElement("strong");
    title.textContent = "Units to Send";
    container.appendChild(title);

    for (const unit in unitsToSend) {
      const row = document.createElement("div");
      row.className = "ds-unit-row";

      const label = document.createElement("label");
      label.textContent = unit;
      label.htmlFor = "ds-baba-" + unit;

      const input = document.createElement("input");
      input.type = "number";
      input.value = unitsToSend[unit];
      input.id = label.htmlFor;
      input.min = 0;

      input.addEventListener("change", () => {
        unitsToSend[unit] = parseInt(input.value) || 0;
        localStorage.setItem("unitsToSend", JSON.stringify(unitsToSend));
      });

      row.appendChild(label);
      row.appendChild(input);
      container.appendChild(row);
    }

    const radiusTitle = document.createElement("div");
    radiusTitle.textContent = "Farm Radius";
    container.appendChild(radiusTitle);

    const radiusInput = document.createElement("input");
    radiusInput.type = "number";
    radiusInput.value = radius;
    radiusInput.min = 1;

    radiusInput.addEventListener("change", () => {
      radius = parseInt(radiusInput.value) || 5;
      localStorage.setItem("farmingRadius", radius.toString());
    });

    container.appendChild(radiusInput);

    const delayTitle = document.createElement("div");
    delayTitle.textContent = "Delay";
    container.appendChild(delayTitle);

    const delayInput = document.createElement("input");
    delayInput.type = "number";
    delayInput.value = farmingIntervalDelay;
    delayInput.min = 1;

    delayInput.addEventListener("change", () => {
      farmingIntervalDelay = parseInt(delayInput.value) || 250;
      localStorage.setItem("farmingDelay", farmingIntervalDelay.toString());
    });

    container.appendChild(delayInput);

    window.DSUI.appendPanel(container);
  }

  function getStartCoordFromHeader() {
    const headerText = document.querySelector("#menu_row2 b")?.textContent;
    const match = headerText?.match(/\((\d+)\|(\d+)\)/);
    if (!match) throw new Error("Start coordinates not found!");
    return { x: parseInt(match[1]), y: parseInt(match[2]) };
  }

  function getDistance(x1, y1, x2, y2) {
    return Math.sqrt((x1 - x2) ** 2 + (y1 - y2) ** 2);
  }

  function fillUnitsAndSend(coords) {
    console.log("[BabaFarmer] Attacking:", coords);

    waitForKeyElements('input[name="x"]', (input) => (input.value = coords.x));
    waitForKeyElements('input[name="y"]', (input) => (input.value = coords.y));

    for (const [unit, amount] of Object.entries(unitsToSend)) {
      waitForKeyElements(
        `input[name="${unit}"]`,
        (input) => (input.value = amount)
      );
    }

    let nextPosition = parseInt(localStorage.getItem("position")) + 1;
    localStorage.setItem("position", nextPosition);

    waitForKeyElements(".village-info", (infoSpan) => {
      const ownerInfo = infoSpan.textContent || "";

      if (ownerInfo.includes("Besitzer: Barbaren")) {
        waitForKeyElements("#target_attack", (attackButton) => {
          attackButton.click();
        });
      } else {
        console.log("[BabaFarmer] Ziel ist Spieler — Entry löschen.");

        waitForKeyElements("img.village-delete", (deleteIcon) => {
          deleteIcon.click();
          const run = farmingInterval;
          setTimeout(() => {
            if (run === farmingInterval) whileFarming(() => location.reload());
          }, farmingIntervalDelay);
        });
      }
    });
  }

  async function getAllVillages() {
    const world = getWorld();
    const url = `https://${world}.die-staemme.de/map/village.txt`;
    console.log("[BabaFarmer] Fetching:", url);

    return new Promise((resolve, reject) => {
      gmXhr({
        method: "GET",
        url,
        onload: function (response) {
          const lines = response.responseText.trim().split("\n");
          const barbarianVillages = [];

          lines.forEach((line) => {
            const fields = line.split(",");
            if (fields.length >= 6) {
              const [id, name, x, y, owner_id, points] = fields;
              if (owner_id === "0") {
                barbarianVillages.push({
                  id: parseInt(id),
                  name: decodeURIComponent(name),
                  x: parseInt(x),
                  y: parseInt(y),
                  points: parseInt(points),
                });
              }
            }
          });

          resolve(barbarianVillages);
        },
        onerror: function (error) {
          console.error("[BabaFarmer] Error fetching village data:", error);
          reject(error);
        },
      });
    });
  }

  async function farmBarbarians() {
    const run = farmingInterval;
    const barbarianVillages = await getAllVillages();
    if (run !== farmingInterval || window.DS_BotGuard?.isActive()) return;
    const { x: originX, y: originY } = getStartCoordFromHeader();

    const nearbyBarbarians = barbarianVillages.filter((village) => {
      const distance = getDistance(originX, originY, village.x, village.y);
      return distance <= radius;
    });

    console.log("[BabaFarmer] Nearby Barbarian Villages:", nearbyBarbarians);

    let position = parseInt(localStorage.getItem("position") || "0");
    if (position >= nearbyBarbarians.length) {
      position = 0;
    }

    localStorage.setItem("position", position.toString());
    const targetVillage = nearbyBarbarians[position];

    if (targetVillage) {
      whileFarming(() => fillUnitsAndSend({ x: targetVillage.x, y: targetVillage.y }));
    } else {
      console.log("[BabaFarmer] No valid target found at position", position);
    }
  }

  function startFarming() {
    if (farmingInterval !== null) return;
    let busy = false;
    const tick = () => whileFarming(() => {
      if (busy) return;
      busy = true;
      farmBarbarians()
        .catch((err) => console.error("[BabaFarmer] farmBarbarians() failed:", err))
        .finally(() => { busy = false; });
    });
    farmingInterval = setInterval(tick, farmingIntervalDelay);
    tick();
  }

  function stopFarming() {
    pending.forEach((observer) => observer.disconnect());
    pending.clear();
    if (farmingInterval) {
      clearInterval(farmingInterval);
      farmingInterval = null;
    }
    console.log("[BabaFarmer] Farming stopped.");
  }

  function createToggleButton() {
    const toggleButton = document.createElement("button");
    toggleButton.id = "dsu-baba-toggle";
    toggleButton.type = "button";
    toggleButton.className = "ds-auto-toggle";
    toggleButton.textContent = farmingEnabled ? "Farming: ON" : "Farming: OFF";
    toggleButton.setAttribute("aria-pressed", String(farmingEnabled));

    toggleButton.addEventListener("click", () => {
      if (window.DS_BotGuard?.isActive()) return;
      farmingEnabled = !farmingEnabled;
      localStorage.setItem("farmingEnabled", JSON.stringify(farmingEnabled));
      toggleButton.textContent = farmingEnabled
        ? "Farming: ON"
        : "Farming: OFF";
      toggleButton.setAttribute("aria-pressed", String(farmingEnabled));

      if (farmingEnabled) {
        startFarming();
      } else {
        stopFarming();
      }
    });

    return toggleButton;
  }

  function observeConfirmButton() {
    const observer = new MutationObserver((mutations, obs) => {
      const button = document.getElementById("troop_confirm_submit");
      if (!button) return;

      console.log("[BabaFarmer] Auto-confirm send.");

      obs.disconnect();
      pending.delete("#troop_confirm_submit");
      whileFarming(() => button.click());
    });

    pending.set("#troop_confirm_submit", observer);
    observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  // --- Initialisierung nach DOM-Ready ---
  function init() {
    if (window.__babaFarmerInitialized) return;
    window.__babaFarmerInitialized = true;
    window.DS_BotGuard?.onChange?.(active => {
      if (active) stopFarming();
    });

    ensurePanelStack();
    createUnitsInputPanel();

    if (farmingEnabled) {
      startFarming();
      observeConfirmButton();
    }
  }

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
