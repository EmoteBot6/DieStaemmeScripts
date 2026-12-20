const { test, expect } = require('./game');

async function openMap(page, openGame, order) {
  const speeds = {
    spear: 18, sword: 22, axe: 18, archer: 18, spy: 9, light: 10, marcher: 10,
    heavy: 11, ram: 30, catapult: 30, knight: 10, snob: 35, militia: 0,
  };
  await page.route('**/interface.php?func=get_unit_info', route => route.fulfill({
    contentType: 'text/xml',
    body: '<config>' + Object.entries(speeds).map(([id, speed]) =>
      `<${id}><speed>${speed}</speed></${id}>`).join('') + '</config>',
  }));
  await openGame('screen=map', ['tooltip', 'mapTravelRange'], order);
  await page.evaluate(() => {
    Object.assign(game_data.village, { x: 500, y: 500 });
    const map = document.querySelector('#map_wrap');
    map.style.cssText = `
      position:relative; width:795px; height:570px; margin:16px 0;
      background:linear-gradient(to right,#ffffff42 1px,transparent 1px) 0 0/53px 38px,
                 linear-gradient(#ffffff42 1px,transparent 1px) 0 0/53px 38px, #507a42;`;
    const sectors = {};
    for (let x = 493; x < 508; x += 5) {
      for (let y = 493; y < 508; y += 5) {
        sectors[x + '_' + y] = {
          x, y, appendElement(el, dx, dy) {
            el.style.left = (x - 493 + dx) * 53 + 'px';
            el.style.top = (y - 493 + dy) * 38 + 'px';
            map.append(el);
          },
        };
      }
    }
    window.TWMap = { map: { scale: [53, 38], sectorSize: 5, _visibleSectors: sectors } };
  });
}

for (const order of [['tooltip.js', 'mapTravelRange.js'], ['mapTravelRange.js', 'tooltip.js']]) {
  test('map range follows the grid and shares the panel styles with ' + order[0] + ' first', async ({ page, openGame }) => {
    await openMap(page, openGame, order);
    await expect(page.locator('#ds-map-tools kbd')).toHaveText(['L', 'B', 'X', 'F']);
    const button = page.locator('#ds-range-toggle');
    const panel = page.locator('#ds-panel-container > #ds-map-range');
    await button.click();
    await expect(panel).toHaveCSS('width', '250px');
    await expect(panel).toBeInViewport();
    await expect(panel).toContainText('500|500');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await panel.getByLabel('Leichte Kavallerie').check();
    await panel.getByLabel('Rammbock').check();
    await expect(panel.getByLabel('Stunden')).toHaveValue('1');
    const map = await page.locator('#map_wrap').boundingBox();
    // The easternmost edges are exactly 6 and 2 tiles from the starting tile.
    for (const [label, radius] of [['Leichte Kavallerie', 6], ['Rammbock', 2]]) {
      const color = await panel.getByLabel(label).evaluate(input =>
        getComputedStyle(input.parentElement).getPropertyValue('--range-color').trim());
      const edge = await page.locator(`.ds-range-overlay path[stroke="${color}"]`).evaluateAll(paths =>
        Math.max(...paths.map(path => path.getBoundingClientRect().right)));
      expect(edge).toBe(map.x + (8 + radius) * 53);
      expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).id,
        { x: edge, y: map.y + 7.5 * 38 })).toBe('map_wrap');
    }
    await page.keyboard.press('f');
    await expect(panel).toHaveCount(0);
    await expect(page.locator('.ds-range-overlay')).toHaveCount(0);
    await page.keyboard.press('f');
    await expect(panel.getByLabel('Rammbock')).toBeChecked();
    await panel.getByRole('button', { name: 'Reichweite schließen' }).click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
  });
}

test('disabling the range module keeps only the existing map shortcuts', async ({ page, openGame }) => {
  await openGame('screen=map', ['tooltip']);
  await expect(page.locator('#ds-map-tools kbd')).toHaveText(['L', 'B', 'X']);
  await page.keyboard.press('f');
  await expect(page.locator('#ds-map-range, #ds-auto-styles')).toHaveCount(0);
});
