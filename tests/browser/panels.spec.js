const { test, expect } = require('./game');

const ids = ['calcScavenge', 'autoScavenge', 'calcMassScavenge', 'babaFarmer'];
const panels = ['#dsu-auto-toggle', '#ds-mass-scav-auto-box', '#dsu-baba-settings'];
const single = 'scavenger.auto.js';
const mass = 'autoRunner.js';
const farmer = 'babaFarmer.js';

test('farmer alone uses one shared panel', async ({ page, openGame }) => {
  await openGame('screen=place', ['babaFarmer']);
  await expect(page.locator('#ds-panel-container > *')).toHaveCount(1);
  const panel = page.locator('#dsu-baba-settings');
  await expect(panel).toHaveCSS('width', '250px');
  await expect(panel.locator('#dsu-baba-toggle')).toHaveCSS('background-color', 'rgb(244, 67, 54)');
});

test('recruiting keeps unrestricted duration fields across reloads', async ({ page, openGame }) => {
  await openGame('screen=train&mode=mass', ['autoRecruit']);
  for (const [unit, value] of [['Seconds', '400'], ['Minutes', '70'], ['Hours', '2']]) {
    const field = page.getByLabel(unit, { exact: true });
    await field.fill(value);
    await field.blur();
  }
  expect(await page.evaluate(() => localStorage.recruitDelaySeconds)).toBe('11800');
  await page.reload();
  await expect(page.getByLabel('Seconds', { exact: true })).toHaveValue('400');
});

test('dev keeps both toggles in view on long pages', async ({ page, openGame }) => {
  await openGame('screen=place&dstools_env=dev', ids.slice(0, 3));
  await page.addStyleTag({ content: '#content_value { height: 3000px }' });
  await expect(page.locator('#ds-panel-container')).toHaveCSS('top', '120px');
  await expect(page.locator('#dsu-auto-toggle button')).toBeInViewport();
  await expect(page.locator('#ds-mass-scav-auto-box button')).toBeInViewport();
});

for (const [id, query] of [
  ['autoRecruit', 'screen=train&mode=mass'],
  ['farmAssistantAuto', 'screen=am_farm'],
]) {
  test(id + ' uses the shared panel and delay styles', async ({ page, openGame }) => {
    await openGame(query, [id]);
    const panel = page.locator('.ds-auto-panel');
    await expect(panel).toHaveCSS('width', '250px');
    const color = id === 'autoRecruit' ? 'rgb(76, 175, 80)' : 'rgb(244, 67, 54)';
    await expect(panel.locator('.ds-auto-toggle')).toHaveCSS('background-color', color);
    await expect(panel.locator('.ds-auto-range input').first()).toHaveCSS('padding', '4px 6px');
  });
}

async function checkStack(page, selectors) {
  const stack = page.locator('#ds-panel-container');
  await expect(stack).toHaveCount(1);
  await expect(stack.locator(':scope > *')).toHaveCount(selectors.length);
  const boxes = [];
  for (const selector of selectors) {
    const panel = stack.locator(selector);
    await expect(panel).toBeVisible();
    const box = await panel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
    const prev = boxes.at(-1);
    if (prev) expect(box.y).toBeGreaterThanOrEqual(prev.y + prev.height);
    boxes.push(box);
  }
  expect(boxes[0].width).toBe(boxes[1].width);
  expect(boxes[0].x).toBe(boxes[1].x);
  if (page.viewportSize().width >= 320) expect(boxes[0].width).toBe(250);
  expect(await stack.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
}

for (const order of [
  [single, mass, farmer], [single, farmer, mass], [mass, single, farmer],
  [mass, farmer, single], [farmer, single, mass], [farmer, mass, single],
]) {
  test('rally point panel layout in load order ' + order.join(' → '), async ({ page, openGame }) => {
    await openGame('screen=place', ids, order);
    const normal = page.getByRole('button', { name: 'Auto Raubzug' });
    const multi = page.getByRole('button', { name: 'Auto Massenraubzug' });
    for (const button of [normal, multi]) {
      await expect(button).toHaveAttribute('aria-pressed', 'false');
      await expect(button).toHaveCSS('background-color', 'rgb(244, 67, 54)');
    }
    await expect(page.locator('#autoEnabledBox')).toBeHidden();
    await expect(page.locator('#dsMassScavAutoEnabled')).toBeHidden();
    await checkStack(page, panels);
    await multi.click();
    await expect(normal).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#ds-mass-scav-auto-status')).toBeVisible();
    await normal.click();
    for (const button of [normal, multi]) {
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(button).toHaveCSS('background-color', 'rgb(76, 175, 80)');
    }
    await checkStack(page, panels);
    await page.setViewportSize({ width: 280, height: 360 });
    await checkStack(page, panels);
    await page.locator('#dsu-baba-settings').scrollIntoViewIfNeeded();
    await expect(page.locator('#dsu-baba-settings')).toBeInViewport();
    await multi.click();
    await expect(page.locator('#ds-mass-scav-auto-status')).toBeHidden();
    await page.reload();
    await expect(normal).toHaveText('Auto Raubzug: ON');
    await expect(multi).toHaveText('Auto Massenraubzug: OFF');
  });
}

for (const mode of ['call', 'scavenge']) {
  test(mode + ' shows both toggles without the farmer', async ({ page, openGame }) => {
    await openGame('screen=place&mode=' + mode, ids);
    await checkStack(page, panels.slice(0, 2));
    await expect(page.locator('#dsu-baba-toggle, #dsu-baba-settings')).toHaveCount(0);
  });
}

test('disabling the mass module leaves the regular toggle available', async ({ page, openGame }) => {
  await openGame('screen=place', ['calcScavenge', 'autoScavenge']);
  await expect(page.getByRole('button', { name: 'Auto Raubzug' })).toBeVisible();
  await expect(page.locator('#ds-mass-scav-auto-box')).toHaveCount(0);
});

test('dev single scavenger fills troops and toggles automation with page-only jQuery', async ({ page, openGame }) => {
  await openGame('screen=place&mode=scavenge&dstools_env=dev', [
    ...ids, 'confirmEnhancerMap', 'autoSender', 'massSupportFilter', 'baseUI', 'incOrganizer', 'notification',
  ]);
  await page.locator('#ds_notif_ok').click();
  const fill = page.getByRole('button', { name: 'Raubzug senden', exact: true });
  await fill.click();
  await expect(page.locator('.unitsInput')).toHaveValue('13');
  await page.locator('#optPerHour').check();
  await fill.click();
  await expect(page.locator('.unitsInput')).toHaveValue('59');
  const toggle = page.getByRole('button', { name: 'Auto Raubzug' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => { document.body.dataset.botProtect = 'forced'; });
  await expect(page.locator('#ds-botguard-banner')).toBeVisible();
  expect(await page.evaluate(() => window.DSScavenger.computeAndFillNext())).toBe(-1);
});
