function massScreen(villages, slots = 1) {
  const cells = Array.from({ length: slots }, (_, i) => `
    <td class="option option-inactive" data-id="${i+1}">
      <input class="status-inactive" type="checkbox">
    </td>`).join('');
  const rows = villages.map(v => '<tr id="scavenge_village_' + v.village_id + '">' + cells + '</tr>');
  const units = { spear: { name: 'Speer', pop: 1 }, light: { name: 'LKav', population: 4 } };
  return `
    <div id="scavenge_mass_screen">
      <table class="candidate-squad-widget">
        <tr><th>Speer</th><th>LKav</th></tr>
        <tr><td><input name="spear" class="unitsInput"></td>
            <td><input name="light" class="unitsInput"></td></tr>
      </table>
      <table class="mass-scavenge-table">${rows.join('')}</table>
      <!-- The settings widget is inserted after the send controls' parent. -->
      <div><div class="buttons-container"><button class="btn-send">Senden</button></div></div>
    </div>
    <script type="text/plain">new ScavengeMassScreen([],${JSON.stringify(units)},1,${JSON.stringify(villages)});</script>`;
}

const singleScreen = `
  <div id="scavenge_screen"><div>
    <div class="candidate-squad-container">
      <table class="candidate-squad-widget">
        <tr><th><a class="unit_link" data-unit="spear"></a></th></tr>
        <tr><td><input class="unitsInput" name="spear">
          <span class="units-entry-all" data-unit="spear">(100)</span></td></tr>
      </table>
    </div>
    <div class="options-container">
      ${[1, 2, 3].map(i => `
        <div class="scavenge-option">
          <div class="preview"></div>
          <button id="free${i}" class="free_send_button">Start</button>
          <button class="premium_send_button">Premium</button>
        </div>`).join('')}
      <div class="scavenge-option"><div class="lock"></div></div>
    </div>
  </div></div>`;

module.exports = { massScreen, singleScreen };
