const { test, expect } = require('./game');

test('saving preferences reloads the same village and preserves the game token', async ({ page, openGame }) => {
  await openGame('screen=dstools&t=93', ['calcMassScavenge']);
  const normal = page.getByRole('checkbox', { name: 'Raubzüge für ein Dorf' });
  const mode = page.getByRole('combobox', { name: 'Modus für Raubzüge für ein Dorf' });
  const mass = page.locator('input[data-id="calcMassScavenge"]');
  await expect(mass).toBeChecked();
  await expect(mode).toBeDisabled();
  await normal.check();
  await mode.selectOption({ label: 'Rechner mit Auto-Raubzug' });
  await mass.uncheck();
  await page.locator('#ds-tools-save').click();
  await page.waitForURL(/_ds_cb=/);
  const params = new URL(page.url()).searchParams;
  expect(params.get('village')).toBe('13366');
  expect(params.get('t')).toBe('93');
  await expect(normal).toBeChecked();
  await expect(mode).toHaveValue('Rechner mit Auto-Raubzug');
  await expect(mass).not.toBeChecked();
  await page.goto(new URL('/game.php?screen=place&village=13366', page.url()).href);
  await expect(page.getByRole('button', { name: 'Auto Raubzug' })).toBeVisible();
  await expect(page.locator('#ds-mass-scav-auto-box')).toHaveCount(0);
});

test('one command setting controls both planners, the risk label and the included files', async ({ page, openGame }) => {
  await openGame('screen=dstools', ['confirmEnhancerMap', 'baseUI', 'incOrganizer', 'notification', 'calcScavenge']);
  const command = page.getByRole('checkbox', { name: 'Befehlsplanung und Auto-Sender' });
  const row = page.getByRole('row').filter({ has: command });
  const mode = row.getByRole('combobox');
  await expect(row.locator('.ds-badge')).toHaveText('legal');
  await mode.selectOption({ label: 'Auto-Sender · Beide Planer' });
  await expect(row.locator('.ds-badge')).toHaveText('illegal');
  await expect(row).toContainText('DS-Ultimate und TwForge');
  await row.getByText('Details').click();
  await expect(row.locator('code')).toContainText('ui/datePicker.js');
  await expect(row.locator('code')).toContainText('modules/dsUltimateTimingSaver.js');
  await expect(row.locator('code')).toContainText('modules/twForgeAutoSender.js');
  await row.getByText('Details').click();
  await page.locator('#ds-tools-save').click();
  await page.waitForURL(/_ds_cb=/);
  await expect(mode).toHaveValue('Auto-Sender · Beide Planer');
  await command.uncheck();
  await expect(mode).toBeDisabled();
  await page.locator('#ds-tools-disable-all').click();
  await expect(page.locator('#ds-tools-settings input:checked')).toHaveCount(0);
  await page.locator('#ds-tools-enable-all').click();
  await expect(mode).toBeEnabled();
  await page.setViewportSize({ width: 360, height: 640 });
  await row.getByText('Details').click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await expect(page.locator('#ds-tools-save')).toBeInViewport();
});

test('fallback announcement can be dismissed once and stays dismissed after reload', async ({ page, openGame }) => {
  await openGame('screen=overview', ['notification']);
  const ok = page.locator('#ds_notif_ok');
  await ok.click();
  await expect(ok).toBeHidden();
  await page.reload();
  await expect(page.locator('td[data-ds-tools]')).toBeVisible();
  await expect(ok).toHaveCount(0);
});
