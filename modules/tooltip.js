(function () {
  'use strict';
  const legend = document.querySelector('#map_legend');
  if (!legend || document.getElementById('ds-map-tools')) return;

  // Map modules can register a button before or after this module loads.
  const ui = window.DSUI ||= {};
  const tools = ui.mapTools ||= document.createElement('div');
  tools.id = 'ds-map-tools';
  tools.insertAdjacentHTML('afterbegin', `
    <style>
      #ds-map-tools {
        display:flex; flex-wrap:wrap; gap:12px; margin-bottom:6px;
      }
      #ds-map-tools > :is(span, button) {
        position:relative; display:inline-flex; align-items:center; gap:10px;
        background:#111; color:#fff; border:0; border-radius:8px; padding:10px 12px;
        box-shadow:0 8px 24px rgba(0,0,0,.2); font:inherit; font-size:14px;
      }
      #ds-map-tools > :is(span, button)::before {
        content:""; position:absolute; top:-6px; left:16px;
        border-left:6px solid transparent; border-right:6px solid transparent; border-bottom:6px solid #111;
      }
      #ds-map-tools kbd {
        font:13px ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace;
        border:1px solid rgba(255,255,255,.25); border-bottom-width:2px;
        padding:0 .55em; border-radius:4px; background:rgba(255,255,255,.08);
      }
      #ds-map-tools button { cursor:pointer; }
      #ds-map-tools button:is(:hover, [aria-pressed="true"]) kbd { background:#fff; color:#111; }
    </style>
    <span><strong>Linien&nbsp;Tool</strong><kbd>L</kbd></span>
    <span><strong>Village&nbsp;Select</strong><kbd>B</kbd></span>
    <span><strong>Distance&nbsp;Calculator</strong><kbd>X</kbd></span>
  `);
  legend.before(tools);
})();
