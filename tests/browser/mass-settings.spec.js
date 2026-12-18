const { test, expect } = require('./game');

test('mass defaults apply to all villages, individual edits persist and clearing resets inputs', async ({ page, openGame }) => {
  await openGame('screen=place&mode=scavenge_mass', ['calcMassScavenge', 'autoScavenge']);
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
