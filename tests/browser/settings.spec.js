const { test, expect } = require('./game');

test('saving preferences reloads the same village and preserves the game token', async ({ page, openGame }) => {
  await openGame('screen=dstools&t=93', ['calcMassScavenge']);
  const normal = page.locator('input[data-id="autoScavenge"]');
  const mass = page.locator('input[data-id="calcMassScavenge"]');
  await expect(mass).toBeChecked();
  await normal.check();
  await mass.uncheck();
  await page.locator('#ds-tools-save').click();
  await page.waitForURL(/_ds_cb=/);
  const params = new URL(page.url()).searchParams;
  expect(params.get('village')).toBe('13366');
  expect(params.get('t')).toBe('93');
  await expect(normal).toBeChecked();
  await expect(mass).not.toBeChecked();
  await page.goto(new URL('/game.php?screen=place&village=13366', page.url()).href);
  await expect(page.getByRole('button', { name: 'Auto Raubzug' })).toBeVisible();
  await expect(page.locator('#ds-mass-scav-auto-box')).toHaveCount(0);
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
