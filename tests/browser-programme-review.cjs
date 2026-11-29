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
    const creator = register.approvedCreators.find(row => row.handle.toLowerCase() === 'nhl');
    const playlist = manifest.uploadsPlaylists.nhl;
    const publishedAt = '2026-11-29T12:00:00Z';
    const ids = ['FIXTURE0001', 'FIXTURE0002', 'FIXTURE0003'];
    await page.clock.setFixedTime(new Date('2026-11-29T18:00:00Z'));
    const automatic = process.env.UTV_TEST_AUTOMATIC === '1';
    let playlistCalls = 0;
    await page.addInitScript(auto => {
      if (window === window.top && !localStorage.getItem('ultimate-tv-v1')) {
        localStorage.setItem('ultimate-tv-v1', JSON.stringify({ key: 'fixture', settings: { auto } }));
      }
    }, automatic);
    await page.route('https://www.googleapis.com/youtube/v3/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/playlistItems')) {
        playlistCalls++;
        return route.fulfill({ json: { items: url.searchParams.get('playlistId') === playlist ?
          ids.map(videoId => ({ contentDetails: { videoId, videoPublishedAt: publishedAt } })) : [] } });
      }
      return route.fulfill({ json: { items: ids.map((id, index) => ({ id,
        snippet: { channelId: creator.channelId, publishedAt, title: 'NHL Highlights Fixture ' + index, liveBroadcastContent: 'none' },
        status: { privacyStatus: index === 2 ? 'private' : 'public', uploadStatus: 'processed', embeddable: true },
        contentDetails: { duration: 'PT6M', ...(index === 1 ? { regionRestriction: { blocked: ['GB'] } } : {}) }
      })) } });
    });
    await page.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:8765/');
    await page.getByRole('button', { name: 'Review programmes' }).click();
    if (!automatic) await page.getByRole('button', { name: 'Find programmes' }).click();
    await page.getByRole("status").filter({ hasText: "Scan finished." }).waitFor();
    const card = page.locator('#network-review article');
    await card.getByRole('heading', { name: 'NHL Highlights Fixture 0' }).waitFor();
    assert.equal(await card.count(), 1);
    assert.equal(playlistCalls, 75);
    await card.getByRole('button', { name: 'Approve' }).click();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')).localClearance), undefined);
    await card.getByRole('checkbox').check();
    await card.getByRole('combobox').selectOption('nhl-breakfast');
    await card.getByRole('button', { name: 'Approve' }).click();
    await page.getByText('Approved for this device.', { exact: false }).waitFor();
    await page.reload();
    await page.getByRole('heading', { name: 'Seven-day guide' }).waitFor();
    const state = await page.evaluate(() => JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2')));
    assert.equal(state.localClearance.FIXTURE0001.reviewed, true);
    assert.equal(state.approvedSchedule.channels['101'].some(row =>
      row.id === ids[0] && row.broadcastDate === '2026-11-30'), true);
    assert.equal(Object.values(state.approvedSchedule.channels).flat().some(row =>
      row.id === ids[0] && row.broadcastDate === '2026-11-29'), false);
    assert.equal(playlistCalls, 75);
    assert.deepEqual(errors, []);
    console.log('PASS review scan, restrictions, explicit approval, reload and UK Midnight Lock');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
