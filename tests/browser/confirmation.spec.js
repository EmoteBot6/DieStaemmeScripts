const { test, expect } = require('./game');

for (const [env, screen] of [['dev', 'map'], ['prod', 'place']]) {
  test(env + ' ' + screen + ' styles both confirmation controls through GM', async ({ page, openGame }) => {
    await page.route('**/game.php?screen=overview', route => route.fulfill({
      contentType: 'text/html', body: '<div></div>',
    }));
    await openGame('screen=' + screen + '&dstools_env=' + env, ['confirmEnhancerMap']);
    await page.addStyleTag({ content: `
      #dialog { width: 480px; background: #f4e4bc; padding: 12px; font: 13px Arial; }
      #dialog td { background: #faf1dc; padding: 4px; }
    ` });
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', `
        <div id="dialog" class="popup_box">
          <div class="village_anchor"><a href="?screen=overview">Dorf</a></div>
          <form action="?action=command">
            <table id="place_confirm_units"><tr><td>Dauer:</td><td>0:00:10</td></tr></table>
            <div style="clear:both"><button id="troop_confirm_submit" type="button">Bestätigen</button></div>
          </form>
        </div>`);
    });
    const toggle = page.locator('#autoSendToggle');
    await expect(toggle).toBeVisible();
    await expect(page.locator('link[rel="stylesheet"]')).toHaveCount(0);
    await expect(toggle).toHaveCSS('display', 'inline-flex');
    await expect(toggle).toHaveCSS('height', '32px');
    await expect(page.locator('#ds-date-picker .apply')).toHaveCSS('background-color', 'rgb(5, 150, 105)');
    await expect(page.locator('#dsTime')).toHaveCSS('border-radius', '8px');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(toggle).toHaveCSS('background-color', 'rgb(11, 31, 26)');
    await page.locator('#dialog').evaluate(el => { el.style.width = '350px'; });
    expect(await page.locator('#dialog form').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
}
