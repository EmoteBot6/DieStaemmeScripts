const { test, expect } = require('./game');

const ids = ['autoScavenge', 'calcMassScavenge', 'babaFarmer'];
const panels = ['#dsu-auto-toggle', '#ds-mass-scav-auto-box', '#dsu-baba-toggle', '#dsu-baba-settings'];
const single = 'scavenger.auto.js';
const mass = 'autoRunner.js';
const farmer = 'babaFarmer.js';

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
  await openGame('screen=place', ['autoScavenge']);
  await expect(page.getByRole('button', { name: 'Auto Raubzug' })).toBeVisible();
  await expect(page.locator('#ds-mass-scav-auto-box')).toHaveCount(0);
});
