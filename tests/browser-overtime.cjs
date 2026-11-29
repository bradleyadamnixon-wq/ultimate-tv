const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    headless: true,
    args: ['--no-sandbox']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const midnight = Date.UTC(2026, 10, 30);
    const signOn = midnight + 6 * 3600000;
    await page.clock.setFixedTime(signOn - 60000);
    await page.addInitScript(() => {
      if (window !== window.top || localStorage.getItem('ultimate-tv-v1')) return;
      localStorage.setItem('ultimate-tv-v1', JSON.stringify({ key: 'fixture', lastSync: Date.now() }));
      const id = 'TEST0000099';
      const video = {
        id, handle: 'WWE', title: 'Fictional headline package', checked: Date.now(),
        published: '2026-11-29T19:00:00Z', duration: 900, public: true,
        embeddable: true, gb: true, ageRestricted: false, state: 'none'
      };
      localStorage.setItem('ultimate-tv-broadcast-v2', JSON.stringify({ videos: { [id]: video } }));
    });
    let finishUploadCheck;
    const check = new Promise(resolve => { finishUploadCheck = resolve; });
    await page.route('https://www.googleapis.com/youtube/v3/**', async route => {
      await check;
      await route.fulfill({ status: 403, json: { error: { message: 'API key fixture rejected' } } });
    });
    await page.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:8765/');
    await page.locator('#nav button').filter({ hasText: 'TV Guide' }).click();
    const tune = () => page.locator('[data-broadcast=tune][data-value="101"]').first().click();
    await tune();
    await page.locator('.overtime-closedown').getByText('OFF AIR', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Watch Overtime Gold' }).click();
    assert.equal(await page.locator('[data-field=tuner]').inputValue(), '103');
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    await page.clock.setFixedTime(signOn + 60000);
    await tune();
    await page.getByRole('heading', { name: 'Updating today’s schedule…' }).waitFor();
    finishUploadCheck();
    await page.waitForFunction(() => Boolean(JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')).dailyBuilt));
    await page.getByRole('heading', { name: 'Intermission' }).waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByText('The upload check was incomplete.', { exact: false }).waitFor();

    const before = await page.evaluate(() => JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')).schedule);
    await page.reload();
    await page.locator('#nav button').filter({ hasText: 'TV Guide' }).click();
    await page.getByRole('heading', { name: 'Seven-day guide' }).waitFor();
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')).schedule), before);
    assert.deepEqual(errors, []);
    console.log('PASS closedown, Gold shortcut, update screen, failed API fallback and persisted lineup');

    const subscriptions = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await subscriptions.clock.setFixedTime(signOn + 60000);
    await subscriptions.addInitScript(() => {
      if (window !== window.top || localStorage.getItem('ultimate-tv-v1')) return;
      const clips = [
        ['TEST0000111', 'skysportsfootball', 'Fictional Championship package', 'UCabcdefghijklmnopqrstuv'],
        ['TEST0000112', 'ESPNnl', 'Fictional Dutch round-up', 'UCbcdefghijklmnopqrstuvw'],
        ['TEST0000113', 'theEFL', 'Fictional Football League review', 'UCcdefghijklmnopqrstuvwx']
      ];
      const sources = clips.map(([, handle]) => ({ handle, name: handle, category: 'Football', status: 'standard' }));
      const resolved = Object.fromEntries(clips.map(([, handle, , id]) =>
        [handle, { id, checked: Date.now() }]));
      const video = Object.fromEntries(clips.map(([id, handle, title]) => [id, {
        id, handle, title, checked: Date.now(), published: '2026-11-29T21:00:00Z',
        duration: 900, embeddable: true, source: 'api', state: 'none'
      }]));
      localStorage.setItem('ultimate-tv-v1', JSON.stringify({ sources, resolved, video }));
    });
    await subscriptions.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:8765/');
    await subscriptions.locator('#nav button').filter({ hasText: 'TV Guide' }).click();
    const channelList = subscriptions.locator('.broadcast-channel-list');
    await channelList.getByText('On Now Fictional Championship package', { exact: false }).waitFor();
    await channelList.getByText('On Now Fictional Dutch round-up', { exact: false }).waitFor();
    await subscriptions.route('https://www.youtube.com/**', route => route.fulfill({ body: '' }));
    await channelList.locator('[data-value="101"]').click();
    assert.match(await subscriptions.locator('#broadcast-player iframe').getAttribute('src'), /TEST0000111/);
    const iframe = await subscriptions.locator('#broadcast-player iframe').boundingBox();
    const logo = await subscriptions.locator('.player-station-brand .channel-logo-101').boundingBox();
    assert.ok(logo.y >= iframe.y + iframe.height);
    assert.ok(Math.abs(logo.x + logo.width - iframe.x - iframe.width) < 2);

    await subscriptions.clock.setFixedTime(signOn + 16 * 60000 + 1000);
    await subscriptions.locator('.station-ident').getByText('Fictional Football League review', { exact: false }).waitFor();
    assert.equal(await subscriptions.locator('#broadcast-player iframe').count(), 0);
    await subscriptions.clock.setFixedTime(signOn + 16 * 60000 + 4000);
    await subscriptions.locator('#broadcast-player iframe[src*="TEST0000113"]').waitFor();
    await subscriptions.getByRole('button', { name: 'Close', exact: true }).click();
    await subscriptions.clock.setFixedTime(signOn + 14 * 60000);
    await channelList.locator('[data-value="101"]').click();
    await subscriptions.locator('#broadcast-player').getByRole('button', { name: 'Full screen', exact: false }).click();
    await subscriptions.waitForFunction(() => document.fullscreenElement?.id === 'modalbody');
    const tuner = subscriptions.locator('#broadcast-player .tvremote');
    const title = subscriptions.locator('#broadcast-player .modalhead');
    const controls = subscriptions.locator('.station-controls-toggle');
    assert.ok(await tuner.isHidden());
    assert.ok(await title.isHidden());
    assert.equal(await subscriptions.locator('.station-clock').textContent(), '06:14');
    assert.match(await subscriptions.locator('.station-ticker').innerText(), /Football League review/);
    await controls.click();
    assert.ok(await tuner.isVisible());
    assert.ok(await title.isVisible());
    await controls.click();
    assert.ok(await tuner.isHidden());
    await subscriptions.clock.setFixedTime(signOn + 15 * 60000);
    await subscriptions.waitForFunction(() => document.querySelector('.station-clock')?.textContent === '06:15');
    await subscriptions.locator('.station-ticker').getByText('Now · 102', { exact: true }).waitFor();
    assert.match(await subscriptions.locator('.station-ticker').innerText(), /Fictional Dutch round-up/);

    for (const [width, height] of [[1280, 591], [1224, 591], [844, 390], [1280, 720], [390, 844]]) {
      await subscriptions.setViewportSize({ width, height });
      const geometry = await subscriptions.evaluate(() => {
        const picture = document.querySelector('#broadcast-player iframe').getBoundingClientRect();
        const logo = document.querySelector('.player-station-brand .channel-logo').getBoundingClientRect();
        const strip = document.querySelector('.player-station-brand').getBoundingClientRect();
        return {
          strip: { left: strip.left, right: strip.right, bottom: strip.bottom },
          picture: { top: picture.top, right: picture.right, bottom: picture.bottom, height: picture.height },
          logo: { top: logo.top, right: logo.right, bottom: logo.bottom },
          width: innerWidth, height: innerHeight
        };
      });
      assert.ok(geometry.picture.height >= 200);
      assert.ok(geometry.picture.top >= 0 && geometry.picture.right <= geometry.width + 1);
      assert.ok(geometry.logo.bottom <= geometry.height + 1, JSON.stringify(geometry));
      if (width / height >= 2) {
        assert.ok(geometry.picture.height >= geometry.height - 1, JSON.stringify(geometry));
        assert.ok(geometry.strip.left >= geometry.picture.right - 1);
        assert.ok(geometry.strip.right <= geometry.width + 1);
      } else {
        assert.ok(geometry.logo.top >= geometry.picture.bottom - 1);
        assert.ok(Math.abs(geometry.logo.right - geometry.picture.right) < 2);
      }
    }

    const afterIdent = signOn + 16 * 60000 + 6000;
    await subscriptions.clock.setFixedTime(afterIdent);
    await subscriptions.locator('.station-ident').waitFor();
    assert.equal(await subscriptions.evaluate(() => document.fullscreenElement?.id), 'modalbody');
    await subscriptions.clock.setFixedTime(afterIdent + 4000);
    await subscriptions.locator('#broadcast-player iframe[src*="TEST0000113"]').waitFor();
    assert.equal(await subscriptions.evaluate(() => document.fullscreenElement?.id), 'modalbody');
    console.log('PASS scheduled and late station idents, automatic tune and uninterrupted app fullscreen');

  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
