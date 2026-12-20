const { test, expect } = require('./game');

test('mass runner enables only planned slots and batches equal squads across villages', async ({ page, openGame }) => {
  await openGame('screen=place&mode=scavenge_mass', ['calcMassScavenge']);
  await page.locator('#ds-mass-mode-select').selectOption('evenSplit');
  await page.locator('.globalUnitToggle[data-unit=light]').uncheck();
  await page.locator('.ds-mass-apply-all').click();
  const limits = page.locator('.villageUnitMax[data-unit=spear]');
  await limits.first().fill('41');
  await limits.last().fill('30');
  await page.evaluate(() => {
    const ns = window.DSTools.massScavenge;
    const first = document.querySelector('#scavenge_village_1');
    const second = document.querySelector('#scavenge_village_2');
    ns.massConfig.getVillageById(2).options = { 1: { scavenging_squad: { unit_counts: { spear: 10 } } } };
    second.cells[0].classList.replace('option-inactive', 'option-active');
    for (const row of [first, second]) {
      row.insertAdjacentHTML('beforeend', `
        <td class="option option-inactive" data-id="2"><input type="checkbox" class="status-inactive"></td>
        <td class="option option-locked" data-id="3"><input type="checkbox" class="status-inactive"></td>`);
      row.querySelectorAll('input').forEach(input => { input.disabled = true; });
    }
    document.querySelector('.unitsInput[name=light]').value = '20';
    document.querySelector('.buttons-container').innerHTML = `
      <a class="btn btn-default btn-send" href="#" disabled="disabled">Senden</a>
      <a class="btn btn-pp btn-send-premium" disabled="disabled">+20%</a>`;
    const send = document.querySelector('.btn-send');
    window.batches = [];
    send.addEventListener('click', event => {
      event.preventDefault();
      const selected = Array.from(document.querySelectorAll('.status-inactive:checked'));
      window.batches.push({
        troops: Array.from(document.querySelectorAll('.unitsInput'), el => Number(el.value)),
        slots: selected.map(cb => [cb.closest('tr').id, cb.closest('td').dataset.id]),
        enabled: !send.hasAttribute('disabled') && selected.every(cb => !cb.disabled),
      });
      selected.forEach(cb => {
        cb.checked = false;
        cb.disabled = true;
        cb.closest('td').classList.replace('option-inactive', 'option-active');
      });
      send.setAttribute('disabled', 'disabled');
    });
    ns.autoRunner.start();
  });
  await expect.poll(() => page.evaluate(() => window.DSTools.massScavenge.autoRunner.isActive()), { timeout: 8000 }).toBe(false);
  expect(await page.evaluate(() => window.batches)).toEqual([
    { troops: [20, 0], slots: [['scavenge_village_1', '1'], ['scavenge_village_2', '2']], enabled: true },
    { troops: [21, 0], slots: [['scavenge_village_1', '2']], enabled: true },
  ]);
  await expect(page.locator('.option-locked input:disabled, .option-active input:disabled')).toHaveCount(6);
  await expect(page.locator('.btn-send-premium[disabled]')).toHaveCount(1);
});

test('apply works with restored markup even when clicks never reach document', async ({ page, openGame }) => {
  await openGame('screen=place&mode=scavenge_mass', ['calcMassScavenge', 'calcScavenge', 'autoScavenge']);
  const apply = page.locator('.ds-mass-apply-all');
  await expect(apply).toBeVisible();
  await page.evaluate(() => {
    const root = document.querySelector('#scavenge_mass_screen');
    const restored = root.cloneNode(true);
    restored.dataset.dsMassEventsBound = '1';
    root.replaceWith(restored);
    restored.addEventListener('click', event => event.stopPropagation());
  });
  await page.locator('.globalUnitMax[data-unit=spear]').fill('37');
  await apply.click();
  await expect(page.locator('.ds-mass-apply-status')).toContainText('Angewendet');
  await expect(page.locator('.villageUnitMax[data-unit=spear]').first()).toHaveValue('37');
  await page.reload();
  await expect(page.locator('.villageUnitMax[data-unit=spear]').last()).toHaveValue('37');
});

test('apply replaces off-page overrides and keeps later draft changes separate', async ({ page, openGame }) => {
  await openGame('screen=place&mode=scavenge_mass', ['calcMassScavenge', 'calcScavenge', 'autoScavenge']);
  const apply = page.locator('.ds-mass-apply-all');
  await expect(apply).toBeVisible();
  await page.evaluate(() => {
    const settings = window.DSTools.massScavenge.settings;
    const st = settings.loadSettings();
    st.perVillage[99] = { units: [], max: {} };
    settings.saveSettings(st);
  });
  const limit = page.locator('.globalUnitMax[data-unit=spear]');
  await limit.fill('25');
  await page.locator('.globalUnitToggle[data-unit=light]').uncheck();
  await apply.click();
  await limit.fill('14');
  await page.locator('.villageUnitMax[data-unit=spear]').first().fill('17');
  await page.reload();
  await expect(limit).toHaveValue('14');
  await expect(page.locator('.villageUnitMax[data-unit=spear]').first()).toHaveValue('17');
  await expect(page.locator('.villageUnitMax[data-unit=spear]').last()).toHaveValue('25');
  for (const id of [99, 100]) {
    expect(await page.evaluate(id => window.DSTools.massScavenge.settings.getVillageConfig(id), id))
      .toEqual({ units: ['spear'], max: { spear: 25 } });
  }
  await apply.click();
  await expect(page.locator('.villageUnitMax[data-unit=spear]').first()).toHaveValue('14');
});

test('mass defaults apply to all villages, individual edits persist and clearing resets inputs', async ({ page, openGame }) => {
  await openGame('screen=place&mode=scavenge_mass', ['calcMassScavenge', 'calcScavenge', 'autoScavenge']);
  const mode = page.locator('#ds-mass-mode-select');
  const limits = page.locator('.villageUnitMax[data-unit=spear]');
  const cavalry = page.locator('.villageUnitToggle[data-unit=light]');
  await mode.selectOption('sameDuration');
  await page.locator('.globalUnitToggle[data-unit=light]').uncheck();
  await page.locator('.globalUnitMax[data-unit=spear]').fill('25');
  await page.locator('.ds-mass-apply-all').click();
  await expect(limits).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    await expect(limits.nth(i)).toHaveValue('25');
    await expect(cavalry.nth(i)).not.toBeChecked();
  }
  await limits.first().fill('17');
  await cavalry.last().check();
  await page.locator('.ds-mass-save').click();
  await page.reload();
  await expect(mode).toHaveValue('sameDuration');
  await expect(limits.first()).toHaveValue('17');
  await expect(limits.last()).toHaveValue('25');
  await expect(cavalry.first()).not.toBeChecked();
  await expect(cavalry.last()).toBeChecked();
  await page.locator('.ds-mass-clear').click();
  await expect(limits.first()).toHaveValue('');
  await expect(cavalry.first()).toBeChecked();
  expect(await page.evaluate(() => localStorage.getItem('DSMassScavengerSettings'))).toBeNull();
});
