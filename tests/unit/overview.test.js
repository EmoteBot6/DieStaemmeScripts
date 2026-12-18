const test = require('node:test');
const assert = require('node:assert/strict');
const { game } = require('../helpers/game');

test('incoming controls survive AJAX replacement without duplicates or changes to supports', async t => {
  const { d, run, clock } = game(t, 'screen=overview');
  run('modules/incOrganizer.js');
  const table = `<table id="commands_incomings">
    <tr class="command-row"><td><div class="quickedit-content">
      <span class="quickedit-label">Name /Fake</span></div></td></tr>
    <tr class="command-row"><td><img src="support.png"><div class="quickedit-content">
      <span class="quickedit-label">Support</span></div></td></tr>
  </table>`;
  for (let i = 0; i < 2; i++) {
    d.body.innerHTML = table;
    await clock.tickAsync(500);
    const [attack, support] = d.querySelectorAll('tr');
    assert.equal(attack.querySelectorAll('.inc-org-btn').length, 10);
    assert.equal(support.querySelectorAll('.inc-org-btn').length, 0);
    assert.equal(d.querySelectorAll('#incOrganizerCss').length, 1);
  }
});

function tribe(t, query, rows) {
  const ctx = game(t, query, `
    <div id="contentContainer"><div id="content_value">
      <h2>Stamm</h2><table class="vis"><tr><td>Other</td></tr></table>
      <table class="vis" id="members">${rows}</table>
    </div></div>`);
  const { w, $, run } = ctx;
  const calls = [];
  $.get = url => {
    const name = new URL(url, w.location).searchParams.get('name');
    calls.push(name);
    const data = [0, 0, 0, name === 'C' ? '300' : '100', 'Now'];
    const html = data.map(x => '<span class="lit-item">' + x + '</span>').join('');
    return $.Deferred().resolve('<div>' + html + '</div>');
  };
  run('modules/tribeStats.js');
  return { ...ctx, calls };
}

for (const query of ['screen=info_ally', 'mode=members&village=1&screen=ally']) {
  test('tribe statistics sort and export encoded names on ' + query, async t => {
    const { d, clock, calls } = tribe(t, query, `
      <tr><th>Name</th><th>P</th></tr>
      <tr><td><a href="?id=1&screen=info_player">A &amp; B</a></td><td>10</td></tr>
      <tr><td><a href="?id=2&screen=info_player">C</a></td><td>10</td></tr>`);
    d.querySelector('#dsu-open-stats').click();
    d.querySelector('#getData').click();
    await clock.tickAsync(4000);
    assert.equal(calls.filter(name => name === 'A & B').length, 8);
    assert.equal(calls.filter(name => name === 'C').length, 8);
    assert.equal(d.querySelector('#members').rows[1].cells[0].textContent, 'C');
    assert.ok(d.querySelector('#CSVCODE').value.includes('A & B'));
    assert.ok(d.querySelector('#BBCODE').value.includes('300'));
  });
}

for (const option of ['Combined', 'Gathering', 'Loot']) {
  test('two header rows stay aligned with statistics column disabled / ' + option, async t => {
    const { d, clock, calls } = tribe(t, 'mode=members&screen=ally', `
      <tr><th>Title</th></tr><tr><th>#</th><th>Name</th></tr>
      <tr><td>1</td><td><a href="?id=1&screen=info_player">K &amp; M</a></td></tr>`);
    d.querySelector('#dsu-open-stats').click();
    d.getElementById(option).checked = false;
    d.getElementById('getData').click();
    await clock.tickAsync(2000);
    const table = d.querySelector('table[data-ds-tribe-stats]');
    assert.equal(table.rows[1].cells.length, 10);
    assert.equal(table.rows[2].cells.length, 10);
    assert.ok(calls.every(name => name === 'K & M'));
    assert.ok(d.getElementById('CSVCODE').value.includes('K & M'));
  });
}
