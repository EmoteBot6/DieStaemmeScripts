const test = require('node:test');
const assert = require('node:assert/strict');
const { game } = require('../helpers/game');

test('market sums late rows, recalculates on input and counts only selected villages', async t => {
  const { d, run, clock, w } = game(t, 'screen=market&mode=call');
  run('modules/addUpRessources.js');
  const row = `<tr><td>
    <input type="checkbox" name="select-village" checked>
    <input name="resource[wood]" value="1234">
    <input name="resource[stone]" value="200">
    <input name="resource[iron]" value="12">
  </td></tr>`;
  d.body.innerHTML = '<table id="village_list"><thead></thead><tbody>' + row + row + '</tbody></table>';
  await clock.tickAsync(10);
  const totals = () => Array.from(d.querySelectorAll('tr.sum .res'), icon => icon.parentNode.textContent);
  assert.deepEqual(totals(), ['2.468', '400', '24']);
  const wood = d.querySelector('[name="resource[wood]"]');
  wood.value = '765';
  wood.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.deepEqual(totals(), ['1.999', '400', '24']);
  d.querySelector('input[type=checkbox]').click();
  assert.deepEqual(totals(), ['1.234', '200', '12']);
});

const production = '<table>' + [0, 1].map(i => `
  <tr class="row_a">
    <td></td><td class="quickedit-vn" data-id="${i+1}">Village ${i} (${500+i}|500)</td><td>10</td>
    <td><span class="wood">${i ? '0' : '8.000'}</span><span class="stone">0</span><span class="iron">0</span></td>
    <td>100000</td><td><a href="?screen=market">5/5</a></td><td>10/100</td>
  </tr>`).join('') + '</table>';
const transport = `<tr class="row_a">
  <td><span class="wood"></span>4.000</td><td></td><td></td><td></td><td>501|500</td>
</tr>`;

test('balancer aggregates incoming transports, skips excluded requests and respects merchant reserves', async t => {
  const { w, $, d, clock, run } = game(t, 'screen=market&mode=resource_balancer', '<div id="content_value"></div>');
  w.game_data.link_base_pure = '/game.php?screen=';
  w.game_data.device = 'desktop';
  let result;
  w.Dialog = { show(name, html) { result = html; } };
  w.UI = { SuccessMessage() {}, ErrorMessage(message) { assert.fail(message); } };
  const endpoints = new Map([
    ['/game.php?screen=overview_villages&mode=prod', production],
    ['/game.php?screen=overview_villages&mode=trader&type=inc', '<table>' + transport.repeat(2) + '</table>'],
  ]);
  const requests = [];
  function response(method, url) {
    assert.equal(method.toUpperCase(), 'GET');
    assert.ok(endpoints.has(url), 'Unexpected endpoint ' + url);
    requests.push(url);
    return endpoints.get(url);
  }
  // The balancer reads the page count synchronously, then uses jQuery per page.
  w.XMLHttpRequest = class {
    open(method, url) { this.responseText = response(method, url); }
    send() {}
  };
  $.ajax = ({ method, url, success }) => success(response(method, url));
  run('modules/resBalancer.js');
  await clock.tickAsync(10);
  const byId = id => d.getElementById(id);
  const incomingCount = () => requests.filter(url => url.includes('type=inc')).length;
  async function calculate(expectedLaunches) {
    byId('rb_start').click();
    await clock.tickAsync(600);
    assert.equal(d.querySelectorAll('#delete_row').length, expectedLaunches);
    result = null;
    byId('btn_result').click();
    assert.match(result, /501\|500/);
    assert.doesNotMatch(result, /NaN|Infinity/);
  }
  assert.ok(byId('include_incoming').checked);
  await calculate(0);
  const initialRequests = incomingCount();
  assert.ok(initialRequests > 0);
  byId('include_incoming').click();
  await calculate(1);
  assert.equal(incomingCount(), initialRequests);
  byId('nr_merchants_reserve').value = '10';
  byId('nr_merchants_reserve').dispatchEvent(new w.Event('change'));
  await calculate(0);
  assert.equal(incomingCount(), initialRequests);
  const saved = JSON.parse(w.localStorage.de123_res_balancer_settings);
  assert.equal(saved.nr_merchants_reserve, '10');
  assert.equal(saved.include_incoming, false);
});
