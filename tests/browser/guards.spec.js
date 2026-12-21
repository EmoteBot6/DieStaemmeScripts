const { test, expect } = require('./game');

test('a fixed quest badge stops both tabs until each reloads, without blocking verification', async ({ openGame, page, context }) => {
  await openGame('screen=place', ['babaFarmer']);
  const banner = '#ds-botguard-banner';
  const toggle = '#dsu-baba-toggle';
  await expect(page.locator(toggle)).toBeVisible();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.evaluate(() => {
    window.GM = { getValue: async (_, fallback) => fallback };
    window.GM_xmlhttpRequest = req => req.onload({ responseText: '{"modules":{}}' });
  });
  await other.addScriptTag({ path: 'main.user.js' });
  await expect(other.locator('[data-ds-tools]')).toBeVisible();
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <div style="position:fixed;right:0;top:0">
        <div class="questlog" id="questlog_new">
          <div class="quest" id="new_quest" onclick="Questlines.showDialog(0, 'main-tab')">
            <div class="quest_new de">Neu</div>
          </div>
          <button hidden class="quest" title="Bot-Schutz" id="verify">Prüfung</button>
        </div>
      </div>`);
    const verify = document.getElementById('verify');
    verify.onclick = () => {
      verify.remove();
      setTimeout(() => { document.body.dataset.verified = 'yes'; }, 1);
    };
  });
  await expect(page.locator(banner)).toHaveCount(0);
  await page.evaluate(() => { document.getElementById('verify').hidden = false; });
  await expect(page.locator(banner)).toBeVisible();
  await expect(other.locator(banner)).toBeVisible();
  await other.evaluate(() => document.body.append('unrelated update'));
  await page.locator('#verify').click();
  await expect(page.locator('body')).toHaveAttribute('data-verified', 'yes');
  await expect(page.locator(banner)).toBeVisible();
  await expect(other.locator(banner)).toBeVisible();
  await page.reload();
  await expect(page.locator(toggle)).toBeVisible();
  await expect(page.locator(banner)).toHaveCount(0);
  await expect(other.locator(banner)).toBeVisible();
  await other.close();
});
