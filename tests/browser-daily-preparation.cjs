const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const register = require('../programme-register.json');
const manifest = require('../network-catalogue.json');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    const creator = register.approvedCreators.find(row => row.handle.toLowerCase() === 'nhl');
    const item = { id: 'FIXTURE0001', snippet: { title: 'NHL Game Highlights | Fixture',
      channelId: creator.channelId, liveBroadcastContent: 'none', publishedAt: '2026-11-29T21:00:00Z' },
      status: { privacyStatus: 'public', uploadStatus: 'processed', embeddable: true }, contentDetails: { duration: 'PT6M' } };
    let calls = 0;
    await page.route('**/network-catalogue.json', route => route.fulfill({ json: { ...manifest, bootstrapVideoIds: {}, videos: [] } }));
    await page.route('https://www.googleapis.com/youtube/v3/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('playlistItems')) {
        calls++;
        return route.fulfill({ json: { items: url.searchParams.get('playlistId') === manifest.uploadsPlaylists.nhl ?
          [{ contentDetails: { videoId: item.id } }] : [] } });
      }
      return route.fulfill({ json: { items: url.searchParams.get('id')?.split(',').includes(item.id) ? [item] : [] } });
    });
    await page.addInitScript(() => {
      if (window === window.top) localStorage.setItem('ultimate-tv-v1', JSON.stringify({ key: 'fixture', settings: { auto: true } }));
    });
    await page.clock.install({ time: new Date('2026-11-30T03:59:30Z') });
    await page.clock.pauseAt(new Date('2026-11-30T03:59:45Z'));
    await page.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:8773/');
    const day = Date.UTC(2026, 10, 30);
    const status = async key => page.evaluate(key => JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2'))?.[key], key);
    const waitForCycle = async key => {
      for (let i = 0; i < 200; i++) {
        if ((await status(key))?.completedDay === day) return;
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      assert.fail('Daily cycle did not complete: ' + key);
    };
    await waitForCycle('bootstrapScan');
    assert.equal(calls, 75);
    assert.equal(await status('editorialScan2'), undefined);
    const bootstrap = await status('approvedSchedule');
    assert.ok(bootstrap.channels['101'].some(row => row.id === item.id && row.broadcastDate === '2026-11-30'));
    // The bootstrap ended only seconds earlier. The 04:00 cycle must still get its own scan.
    await page.clock.runFor(15000);
    await waitForCycle('editorialScan2');
    assert.equal(calls, 150);
    const prepared = await status('approvedSchedule');
    assert.equal(prepared.preparedAt, Date.parse('2026-11-30T04:00:00Z'));
    await page.clock.runFor(2 * 60000);
    assert.equal(calls, 150);
    assert.deepEqual(errors, []);
    console.log('PASS first-run UK bootstrap, 04:00 refresh immediately after bootstrap, schedule rebuild and no duplicate scan');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
