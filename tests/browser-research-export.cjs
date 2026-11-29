const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    const fixtureKey = 'test-browser-key';
    let fail = true;
    let creatorCalls = 0;
    let firstBatchCalls = 0;
    await page.clock.setFixedTime(new Date('2026-11-30T13:00:00Z'));
    await page.addInitScript(key => {
      localStorage.setItem('ultimate-tv-v1', JSON.stringify({ key, settings: { auto: false } }));
      localStorage.setItem('ultimate-tv-broadcast-v2', JSON.stringify({ dailyBuilt: Date.UTC(2026, 10, 30) }));
    }, fixtureKey);
    await page.route('https://www.googleapis.com/youtube/v3/**', route => {
      const url = new URL(route.request().url());
      assert.equal(url.searchParams.get('key'), fixtureKey);
      const resource = url.pathname.split('/').at(-1);
      if (resource === 'channels') {
        creatorCalls++;
        return route.fulfill({ json: { items: [{ id: 'UCsample', contentDetails:
          { relatedPlaylists: { uploads: 'UUsample' } } }] } });
      }
      if (resource === 'playlistItems') {
        const next = url.searchParams.has('pageToken');
        const ids = Array.from({ length: next ? 1 : 50 }, (_, i) => ({
          contentDetails: { videoId: 'VID' + String(next ? 50 : i).padStart(8, '0') }
        }));
        return route.fulfill({ json: { items: ids, ...(next ? {} : { nextPageToken: 'next' }) } });
      }
      const ids = url.searchParams.get('id').split(',');
      if (ids.length === 50) firstBatchCalls++;
      if (ids.length === 1 && fail) {
        fail = false;
        return route.fulfill({ status: 403, json: { error: { errors: [{ reason: 'quotaExceeded' }] } } });
      }
      return route.fulfill({ json: { items: ids.map(id => ({
        id, snippet: { title: 'Fixture', description: 'Raw description', publishedAt: '2026-11-29T09:00:00Z' },
        contentDetails: { duration: 'PT5M', regionRestriction: { allowed: ['GB'] } }, status: { embeddable: true }
      })) } });
    });
    await page.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:3000/');
    const open = () => page.getByRole('button', { name: 'Settings' }).click();
    const start = () => page.getByRole('button', { name: 'Collect Research Data' }).click();
    await open();
    await start();
    await page.getByText(/Collection paused/).waitFor();
    assert.equal(creatorCalls, 1);
    await page.reload();
    await open();
    await start();
    await page.getByText(/75\/75 creators checked/).waitFor({ timeout: 60000 });
    assert.equal(creatorCalls, 75);
    assert.equal(firstBatchCalls, 75);
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export JSON' }).click();
    const content = await fs.readFile(await (await downloaded).path(), 'utf8');
    const report = JSON.parse(content);
    assert.equal(report.creators.length, 75);
    assert.ok(report.creators.every(row => row.videos.length === 51));
    assert.deepEqual(report.creators[0].videos[0].regionRestriction, { allowed: ['GB'] });
    assert.ok(!content.includes(fixtureKey));
    console.log('PASS collection resumes through reload and one JSON export covers 75 creators');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
