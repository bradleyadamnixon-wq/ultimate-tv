const assert = require('node:assert/strict');
const { chromium } = require('playwright');

(async () => {
  const key = process.env.UTV_YOUTUBE_API_KEY;
  const url = process.env.ULTIMATE_TV_TEST_URL;
  if (!key || !url) {
    throw Error('Real playback acceptance requires an app URL and a YouTube Data API key configured privately in the environment.');
  }
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const page = await browser.newPage({ timezoneId: 'Europe/London' });
    await page.goto(url);
    await page.getByRole('heading', { name: 'Seven-day guide' }).waitFor();
    assert.equal(await page.locator('#conn').textContent(), '○ API not connected');
    await page.locator('#nav').getByRole('button', { name: 'Settings' }).click();
    await page.locator('#key').fill(key);
    await page.getByRole('button', { name: 'Save & test connection' }).click();
    await page.getByText('Scan finished.', { exact: false }).waitFor({ timeout: 300000 });
    await page.locator('#nav').getByRole('button', { name: 'TV Guide' }).click();
    const summary = await page.evaluate(() => {
      const state = JSON.parse(localStorage.getItem('ultimate-tv-broadcast-v2'));
      const plan = state.approvedSchedule;
      const now = Date.now();
      const day = new Date(plan.day).toISOString().slice(0, 10);
      return Object.entries(plan.channels).map(([channel, programmes]) => ({
        channel, scheduledToday: programmes.filter(row => row.id && row.broadcastDate === day).length,
        current: programmes.find(row => row.start <= now && now < row.end)?.id || null
      }));
    });
    console.table(summary);
    const stations = ['101', '102', '103', '201', '301', '401', '501'];
    assert.deepEqual(summary.map(row => row.channel), stations);
    const failures = [];
    for (const { channel, scheduledToday, current } of summary) {
      if (!scheduledToday || !current) {
        failures.push(channel + ' had no playable programme at test time.');
        continue;
      }
      await page.locator(`[data-broadcast="tune"][data-value="${channel}"]`).click();
      try {
        await page.waitForFunction(expected => {
          const iframe = document.querySelector('#playerwrap iframe');
          const player = iframe && window.YT?.get?.(iframe.id);
          return player?.getVideoData()?.video_id === expected && player.getPlayerState() === 1;
        }, current, { timeout: 25000 });
        console.log(channel + ' playing ' + current);
      } catch {
        failures.push(channel + ' did not report YouTube PLAYING for ' + current + '.');
      } finally {
        await page.getByRole('button', { name: 'Close', exact: true }).click();
      }
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
