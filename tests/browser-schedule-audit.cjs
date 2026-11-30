const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require('playwright');
const register = require('../programme-register.json');
const manifest = require('../network-catalogue.json');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ acceptDownloads: true, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const creator = register.approvedCreators.find(row => row.handle.toLowerCase() === 'nhl');
    const id = 'FIXTURE0001';
    const item = { id, handle: 'nhl', channelId: creator.channelId, matches: ['nhl-breakfast'],
      title: '<Fixture> NHL highlights', kind: 'highlight', duration: 1800, uk: true, embeddable: true,
      public: true, ageAppropriate: true, reviewed: true, publishedAt: '2026-11-29T10:00:00Z',
      checkedAt: '2026-11-29T12:00:00Z', approvedAt: '2026-11-29T12:00:00Z' };
    let seed = [item];
    await page.route('**/network-catalogue.json', route => route.fulfill({ json:
      { ...manifest, release: seed.length ? 'audit-test-original' : 'audit-test-empty', videos: seed }
    }));
    await page.route('https://www.youtube.com/embed/**', route => route.fulfill({ body: 'Fixture iframe' }));
    await page.addInitScript(() => {
      if (window !== window.top) return;
      window.YT = { Player: class {
        constructor(_, { events }) { queueMicrotask(() => events.onStateChange({ data: 1 })); }
        destroy() {}
      } };
    });
    await page.clock.setFixedTime(new Date('2026-11-30T06:35:00Z'));
    await page.goto(process.env.ULTIMATE_TV_TEST_URL || 'http://127.0.0.1:8769/');
    const exportSchedule = async (format, date = 'today', station = '') => {
      await page.locator('#audit-format').selectOption(format);
      await page.locator('#audit-date').selectOption(date);
      await page.locator('#audit-station').selectOption(station);
      const download = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download Schedule' }).click();
      const file = await download;
      return [await fs.readFile(await file.path(), 'utf8'), file.suggestedFilename()];
    };
    const [body, name] = await exportSchedule('json');
    const report = JSON.parse(body);
    const catalogueDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download audit catalogue' }).click();
    const catalogueFile = await catalogueDownload;
    const auditCatalogue = JSON.parse(await fs.readFile(await catalogueFile.path(), 'utf8'));
    assert.equal(auditCatalogue.creatorDiscovery.length, 75);
    assert.equal(auditCatalogue.scheduleRevision, report.days[0].scheduleRevision);
    assert.equal(auditCatalogue.candidates.find(row => row.id === id).eligibleAtCutoff, true);
    const replayRegister = { ...register, activeOccurrences: auditCatalogue.replay.activeOccurrences,
      programmingFreshnessHours: auditCatalogue.replay.programmingFreshnessHours };
    const engine = require('../approved-network.js');
    const replay = engine.plan(engine.compile(replayRegister), auditCatalogue.replay.scheduledVideos, auditCatalogue.replay.settings);
    for (const station of report.days[0].stations) {
      const start = Date.parse(report.days[0].midnightLockCutoff);
      const end = Date.parse('2026-12-01T00:00:00Z');
      const expected = station.timeline.map(row => [row.videoId, row.status, Date.parse(row.generatedStart), Date.parse(row.generatedEnd)]);
      const actual = replay.channels[station.channel].filter(row => row.kind === 'off_air' ?
        row.end > start && row.start < end : row.broadcastDate === '2026-11-30')
        .map(row => [row.id, row.kind, row.start, row.end]);
      assert.deepEqual(actual, expected);
    }
    assert.match(await page.locator('.broadcast-guide').innerText(), /Uploaded 29 Nov 2026/);
    assert.equal(name, 'Ultimate-TV-Schedule-2026-11-30.json');
    assert.equal(report.timezone, 'Europe/London');
    const completeDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Complete Audit' }).click();
    const completeFile = await completeDownload;
    const complete = JSON.parse(await fs.readFile(await completeFile.path(), 'utf8'));
    assert.equal(complete.revision, complete.schedule.days[0].scheduleRevision);
    assert.equal(complete.revision, complete.catalogue.scheduleRevision);
    assert.equal(complete.catalogue.creatorDiscovery.length, 75);
    const [today] = report.days;
    assert.equal(today.registerVersion, register.version);
    assert.equal(today.stations.length, 7);
    assert.equal(today.stations.flatMap(station => station.reservations).length,
      register.rollingWeeklySchedule.entries.filter(row => row.day === 'Mon').length);
    const airing = today.stations[0].timeline.find(row => row.videoId === id);
    assert.equal(airing.actualVideoTitle, item.title);
    assert.equal(airing.observedStart, null);
    assert.equal(airing.commissionedTargetStart, '2026-11-30T06:30:00.000Z');
    await page.locator('[data-broadcast=tune][data-value="101"]').first().click();
    await page.waitForFunction(() => document.getElementById('playstatus')?.textContent === '');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    const [withObservation] = await exportSchedule('json');
    assert.equal(JSON.parse(withObservation).days[0].stations[0].timeline.find(row =>
      row.videoId === id).observedStart, '2026-11-30T06:35:00.000Z');
    const [csv] = await exportSchedule('csv', 'today', '101');
    assert.match(csv, /NHL Breakfast/);
    assert.doesNotMatch(csv, /Save Point/);
    const [html] = await exportSchedule('html');
    assert.match(html, /&lt;Fixture&gt; NHL highlights/);
    const [week] = await exportSchedule('json', 'week');
    assert.equal(JSON.parse(week).days.length, 7);
    assert.equal(JSON.parse(week).days[1].timelineStatus, 'provisional');

    seed = [];
    await page.clock.setFixedTime(new Date('2026-11-30T12:00:00Z'));
    await page.reload();
    const [afterRevision] = await exportSchedule('json');
    assert.ok(JSON.parse(afterRevision).days[0].originalSchedule.stations[0].timeline.some(row => row.videoId === id));
    assert.ok(JSON.parse(afterRevision).days[0].stations[0].timeline.some(row => row.videoId === id));
    await page.clock.setFixedTime(new Date('2026-12-01T12:00:00Z'));
    await page.reload();
    const [historic] = await exportSchedule('json', '2026-11-30');
    assert.equal(JSON.parse(historic).days[0].timelineStatus, 'final_recorded_schedule');
    assert.ok(JSON.parse(historic).days[0].originalSchedule.stations[0].timeline.some(row => row.videoId === id));
    assert.ok(JSON.parse(historic).days[0].finalRecordedTimeline[0].timeline.some(row => row.videoId === id && row.observedStart));
    assert.deepEqual(errors, []);
    console.log('PASS seven-station schedule and catalogue replay, visible upload date, playback observations and recorded history');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
