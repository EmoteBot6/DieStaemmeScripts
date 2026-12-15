// modules/notification.js
/* global Dialog, GM_info, GM */
(() => {
  "use strict";

  // idempotent
  if (window.__dsToolsNotificationLoaded) return;
  window.__dsToolsNotificationLoaded = true;

  const LOG = (...a) => console.info("[DS-Notification]", ...a);

  // Nur im echten TW-Game (game.php)
  if (!location.href.includes("game.php")) {
    LOG("skip: not game.php");
    return;
  }

  // Version ermitteln
  const SCRIPT_VERSION =
    typeof GM_info !== "undefined" && GM_info?.script?.version
      ? GM_info.script.version
      : window.DS_TOOLS_VERSION || "unknown";

  // -----------------------------
  // >>> DEIN POPUP-INHALT <<<
  // Für eine neue Ankündigung die ID ändern.
  // -----------------------------
  const POPUP = {
    enabled: true,
    id: "2026-02-22-support-announcement-v4",
    title: "DS-Tools - Ankündigung",
    headline: `Danke für euren Support!`,
    profileImage:
      "https://pbs.twimg.com/profile_images/1456997417807716357/oX-R0v9l_400x400.png",
    headerNote:
      "Freut mich riesig, dass du das Tool aktiv nutzt.",
    body: [
      "Ich mache eine Die-Stämme-Pause, daher wird das Tool vermutlich vorerst nicht mehr aktiv weiterentwickelt. Die Zeit mit euch und die Entwicklung an dem Projekt hat mir wirklich viel Spaß gemacht.",
      "Wenn ihr dringende Umsetzungswünsche oder Ideen habt, meldet euch gerne direkt bei mir über Discord oder auf Buy Me a Coffee. Über jede Unterstützung freue ich mich wirklich sehr.",
      "Das Repository bleibt natürlich offen: Ihr könnt gerne auf GitHub beitragen, Pull Requests erstellen und Issues anlegen. Ich schaue mir PRs definitiv an.",
      "Wenn euch das Tool hilft, teilt es gern mit Freunden, Familie und euren Stammesmitgliedern.",
    ],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/EmoteBot6/DieStaemmeScripts",
      },
      {
        label: "Pull Requests",
        href: "https://github.com/EmoteBot6/DieStaemmeScripts/pulls",
      },
      {
        label: "Issues",
        href: "https://github.com/EmoteBot6/DieStaemmeScripts/issues",
      },
    ],
    supportLink: "https://buymeacoffee.com/emotebot",
    footerNote:
      "Danke für die gemeinsame Zeit. Dieses Popup erscheint nur einmal pro Ankündigung.",
  };

  const TOKEN = String(POPUP.id); // <-- nur diese ID entscheidet
  const STORE_KEY = "dsTools.notification.lastSeenId";

  async function getSeenToken() {
    try {
      if (localStorage.getItem(STORE_KEY) === TOKEN) return TOKEN;
    } catch {}
    try { return await GM.getValue(STORE_KEY, ""); } catch { return ""; }
  }

  async function setSeenToken(token) {
    // Ein sofortiger Reload darf die Bestätigung nicht verlieren.
    try { localStorage.setItem(STORE_KEY, token); } catch {}
    try { await GM.setValue(STORE_KEY, token); } catch {}
  }

  function buildInnerHtml() {
    const links = POPUP.links
      .map(
        (l) =>
          `<a href="${l.href}" target="_blank" rel="noopener noreferrer">${l.label}</a>`
      )
      .join(" &nbsp;|&nbsp; ");

    const body = POPUP.body
      .map((x) => `<p style="margin:0 0 10px 0; line-height:1.45;">${x}</p>`)
      .join("");

    return `
      <div style="position:relative; padding-right:86px;">
        <img
          src="${POPUP.profileImage}"
          alt="Profilbild"
          style="position:absolute; top:0; right:0; width:72px; height:72px; border-radius:50%; border:2px solid #b08a42; object-fit:cover;"
        />
      <h2 style="margin:0 0 10px 0;">${POPUP.headline}</h2>
      <div style="font-size:12px; opacity:.85; margin-top:8px;">${POPUP.headerNote}</div>
      <table class="vis" style="width:100%; margin-bottom:12px;">
        <tr><th>Ankündigung</th></tr>
        <tr><td style="padding:8px 10px;">${body}</td></tr>
      </table>
      <div style="text-align:center; margin: 0 0 14px 0;">
        <a href="${POPUP.supportLink}" target="_blank" rel="noopener noreferrer" style="font-size:16px; font-weight:700;">Buy me a coffee</a>
      </div>
      <div style="margin: 0 0 10px 0; text-align:center;">${links}</div>
      <div style="font-size:12px; opacity:.85; margin-top:8px;">${POPUP.footerNote}</div>
      <div style="text-align:right; margin-top:12px;">
        <a href="#" class="btn" id="ds_notif_ok">OK</a>
      </div>
      </div>
    `;
  }

  function showViaDialog(onClosed) {
    if (typeof Dialog === "undefined" || typeof Dialog?.show !== "function") return false;

    const name = "ds_tools_notification";
    Dialog.show(name, buildInnerHtml());

    const boxId = `popup_box_${name}`;
    function finish() {
      observer.disconnect();
      document.removeEventListener("click", handleClick, true);
      onClosed();
    }

    function handleClick(ev) {
      const ok = ev.target.closest("#ds_notif_ok");
      if (!ok && !ev.target.closest(`#${boxId} .popup_box_close`)) return;
      finish();
      if (!ok) return;
      ev.preventDefault();
      const closeBtn = document.querySelector(`#${boxId} .popup_box_close`);
      if (closeBtn) closeBtn.click();
      else document.getElementById(boxId)?.remove();
    }

    // Auch beim Schließen per Escape oder über das Spiel aufräumen.
    const observer = new MutationObserver(() => {
      const box = document.getElementById(boxId);
      if (!box || box.hidden || box.style.display === "none") finish();
    });
    const box = document.getElementById(boxId);
    if (box) observer.observe(box, { attributes: true, attributeFilter: ["hidden", "style"] });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", handleClick, true);

    return true;
  }

  function showViaPopupDiv(onClosed) {
    const id = "ds_notification_popup";
    if (document.getElementById(id)) return;

    const wrap = document.createElement("div");
    wrap.id = id;
    wrap.className = "popup_style";
    wrap.style.cssText = [
      "display:block",
      "position:fixed",
      "top:15%",
      "left:50%",
      "transform:translateX(-50%)",
      "z-index:99999",
      "width:560px",
      "max-width:calc(100vw - 40px)",
    ].join(";");

    wrap.innerHTML = `
      <div class="popup_menu">
        <p style="display:inline;">${POPUP.title}</p>
        <a href="#" id="ds_notification_close">Schließen</a>
      </div>
      <div class="popup_content" style="max-height:70vh; overflow:auto;">
        ${buildInnerHtml()}
      </div>
    `;

    document.body.appendChild(wrap);

    const close = (ev) => {
      ev?.preventDefault?.();
      onClosed();
      wrap.remove();
    };

    wrap
      .querySelector("#ds_notification_close")
      ?.addEventListener("click", close);
    wrap.querySelector("#ds_notif_ok")?.addEventListener("click", close);
  }

  async function run() {
    if (!POPUP.enabled) {
      return;
    }

    const seen = await getSeenToken();
    LOG("version=", SCRIPT_VERSION, "seenToken=", seen);

    if (seen === TOKEN) {
      LOG("skip: already seen");
      return;
    }

    const onClosed = async () => {
      await setSeenToken(TOKEN);
      LOG("marked as seen:", TOKEN);
    };

    const ok = showViaDialog(onClosed);
    if (!ok) showViaPopupDiv(onClosed);
  }

  run();
})();

