const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const register = require('../programme-register.json');
const manifest = require('../network-catalogue.json');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const midnight = Date.UTC(2026, 10, 30);
    const signOn = midnight + 6 * 3600000;
    const creator = register.approvedCreators.find(row => row.handle.toLowerCase() === 'nhl');
    const video = {
      id: 'FIXTURE0001', handle: 'nhl', channelId: creator.channelId, matches: ['nhl-breakfast'],
      publishedAt: '2026-11-29T22:00:00Z', checkedAt: '2026-11-29T23:00:00Z', approvedAt: '2026-11-29T23:30:00Z',
      duration: 600, public: true, ageAppropriate: true, uk: true, embeddable: true, reviewed: true, kind: 'highlight'
    };
    await page.route('**/network-catalogue.json', route => route.fulfill({ json: { ...manifest, videos: [video] } }));
    await page.route('https://www.youtube.com/embed/**', route => route.fulfill({ body: 'Fixture iframe' }));
    await page.addInitScript(() => {
      if (window !== window.top) return;
      window.YT = { Player: class {
        constructor(_, { events }) { setTimeout(() => events.onError({ data: 150 }), 0); }
        destroy() {}
      } };
      if (!localStorage.getItem('ultimate-tv-broadcast-v2')) {
        localStorage.setItem('ultimate-tv-broadcast-v2', JSON.stringify({ lastTuned: '402', ledger: [{ id: 'retired' }] }));
      }
    });
    await page.clock.setFixedTime(signOn - 60000);
    await page.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:8765/');
    const tune = () => page.locator('[data-broadcast=tune][data-value="101"]').first().click();
    assert.equal(await page.locator('[data-field=channel]').inputValue(), '401');
    await tune();
    await page.locator('.overtime-closedown').getByText('OFF AIR', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.clock.setFixedTime(signOn + 60000);
    await tune();
    await page.locator('.station-ident').getByText('Intermission').waitFor();
    await page.locator('.station-ident .ident-preview').getByText('NHL Breakfast', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.clock.setFixedTime(signOn + 31 * 60000);
    await tune();
    const embed = new URL(await page.locator('#playerwrap iframe').getAttribute('src'));
    assert.equal(embed.searchParams.get('start'), '60');
    await page.getByRole('status').filter({ hasText: 'YouTube could not play this programme' }).waitFor();
    await page.clock.setFixedTime(signOn + 41 * 60000);
    await page.locator('.station-ident').getByText('Intermission').waitFor();
    await page.reload();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("ultimate-tv-broadcast-v2")).approvedHistory?.length);
    const data = await page.evaluate(() => JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')));
    assert.equal(data.ledger[0].id, 'retired');
    assert.equal(data.approvedHistory[0].id, video.id);
    assert.deepEqual(errors, []);
    console.log('PASS closedown, migration, ident, elapsed tune-in, simulated YouTube failure and persisted airing');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
