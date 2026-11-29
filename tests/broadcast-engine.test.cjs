const assert = require('node:assert/strict');
const { test } = require('node:test');
const engine = require('../broadcast-engine.js');
const master = require('../master-programming.json');
const DAY = 86400000;
const START = Date.UTC(2026, 10, 30);
const AS_OF = START - 1000;

function video(i, handle, overrides = {}) {
  return {
    id: 'TEST' + String(i).padStart(7, '0'),
    title: 'Fictional episode ' + i,
    handle, duration: 600, state: 'none', kind: 'full',
    public: true, embeddable: true, gb: true, ageRestricted: false,
    approved: true, checked: AS_OF, published: new Date(AS_OF - DAY).toISOString(),
    ...overrides
  };
}

test('master roster, all 568 blocks and UK daylight saving transitions', () => {
  assert.deepEqual(engine.validate(master), { channels: 8, creators: 75, blocks: 568 });
  for (const [start, hours] of [[Date.UTC(2026, 2, 23), 167], [Date.UTC(2026, 9, 18, 23), 169]]) {
    const plan = engine.plan(master, [], [], start);
    const audit = engine.audit(plan);
    assert.deepEqual(audit.errors, []);
    assert.equal(audit.total / (8 * 3600000), hours);
    assert.equal(audit.filled, 0);
  }
  assert.equal(engine.at(Date.UTC(2026, 2, 29), 90), Date.UTC(2026, 2, 29, 1));
  assert.equal(engine.at(Date.UTC(2026, 9, 25), 90), Date.UTC(2026, 9, 25, 0, 30));
});

test('approval is independent of API eligibility and expired metadata fails closed', () => {
  const fixture = video(1, 'WWE');
  assert.ok(engine.eligible(fixture, START));
  for (const invalid of [
    { approved: false }, { public: false }, { gb: false }, { ageRestricted: true },
    { embeddable: false }, { checked: START - 30 * DAY }, { state: 'upcoming' }, { state: 'live' }
  ]) assert.equal(engine.eligible({ ...fixture, ...invalid }, START), false);
});

test('network never overlaps canonical documentaries, truncates videos or invents content', () => {
  const videos = [
    video(1, 'historyhit', { kind: 'documentary', identity: 'same-documentary' }),
    video(2, 'AbsoluteHistoryChannel', { kind: 'documentary', identity: 'same-documentary' }),
    video(3, 'FallofCivilizations', { kind: 'documentary', duration: 800000 })
  ];
  const plan = engine.plan(master, videos, [], START, AS_OF);
  assert.deepEqual(engine.audit(plan).errors, []);
  const airings = Object.values(plan.channels).flat().filter(row => row.id);
  assert.ok(airings.length);
  for (const p of airings) assert.equal(p.end - p.start, videos.find(v => v.id === p.id).duration * 1000);
});

test('verified Jet Lag order is independent of viewing history and spoiler clips are withheld', () => {
  const a = video(4, 'JetLagTheGame'), b = video(5, 'JetLagTheGame');
  const spoiler = video(6, 'JetLagTheGame', { kind: 'clip', duration: 60, afterEpisode: b.id });
  const series = [{ key: 'jet-lag', handle: a.handle, verified: true, ids: [a.id, b.id] }];
  const plan = engine.plan(master, [b, a, spoiler], series, START, AS_OF, [], { history: { [a.id]: { time: 555 } } });
  const airings = plan.channels['402'].filter(r => r.id);
  assert.equal(airings[0].id, a.id);
  assert.ok(!airings.some(r => r.id === spoiler.id));
  assert.deepEqual(engine.audit(plan).errors, []);
});

test('Transformers stays overnight and Jake and Amir only fills gaps', () => {
  const robot = video(7, 'transformers');
  const filler = video(8, 'JakeandAmir', { kind: 'clip', duration: 60 });
  const series = [{ key: 'robots', handle: robot.handle, verified: true, ids: [robot.id] }];
  const plan = engine.plan(master, [robot, filler], series, START, AS_OF);
  const rows = plan.channels['401'].filter(r => r.id);
  assert.ok(rows.some(r => r.id === robot.id));
  assert.ok(rows.some(r => r.id === filler.id));
  for (const r of rows) {
    if (r.id === robot.id) assert.ok(engine.parts(r.start).hour < 2 && engine.parts(r.end - 1).hour < 2);
    else assert.equal(r.kind, 'filler');
  }
});

test('live allocation deduplicates match identity and protects Gold', () => {
  const handles = master.networkRules.sharedPools[0].handles;
  const live = { kind: 'live', state: 'live', actualStart: AS_OF, priority: 80 };
  const main = video(9, handles[0], { ...live, identity: 'match' });
  const duplicate = video(10, handles[1], { ...live, identity: 'match', priority: 79 });
  const alt = video(11, handles[2], { ...live, priority: 50 });
  const premiere = video(12, handles[3], { ...live, kind: 'premiere', priority: 100 });
  assert.deepEqual(engine.allocateLive([main, duplicate, alt, premiere], handles, START), { 101: main, 102: alt });
  assert.deepEqual(engine.allocateLive([{ ...main, actualEnd: START }], handles, START), {});
});

test('Sunday Sports 1 leads with Saturday and includes Friday before repeats', () => {
  const start = Date.UTC(2026, 10, 29, 10);
  const checked = start - 1000;
  const fit = { checked, duration: 120, kind: 'highlight', published: '2026-11-29T07:00:00Z' };
  const saturday = video(20, 'skysportsfootball', { ...fit, footballMatchDate: '2026-11-28' });
  const friday = video(21, 'theEFL', { ...fit, published: '2026-11-29T08:00:00Z', footballMatchDate: '2026-11-27' });
  const unreviewed = video(22, 'skysportspremierleague', { ...fit, approved: false, footballMatchDate: '2026-11-28' });
  const config = structuredClone(master);
  for (const channel of config.channels.slice(1)) {
    for (const block of channel.week.Sun) block.enabled = false;
  }
  const plan = engine.plan(config, [friday, saturday, unreviewed], [], start, checked);
  const rows = plan.channels['101'];
  assert.equal(rows[0].id, saturday.id);
  assert.equal(rows[1].id, friday.id);
  assert.ok(rows.every(row => row.id !== unreviewed.id));
  const sunday = rows.filter(row => row.id === saturday.id && engine.civil(row.start) === engine.civil(start));
  assert.ok(sunday.length >= 2);
  assert.ok(sunday.every((row, i) => !i || row.start - sunday[i - 1].start >= 3 * 3600000));
  assert.deepEqual(engine.audit(plan).errors, []);
});

test('Sunday Premier League review airs approved Sky match highlights before analysis', () => {
  const start = Date.UTC(2026, 10, 29, 9);
  const details = { checked: start, footballMatchDate: '2026-11-28', duration: 190 };
  const sky = 'skysportspremierleague';
  const highlights = video(30, sky, { ...details, kind: 'highlight' });
  const reaction = video(31, sky, { ...details, kind: 'analysis' });
  const otherCreator = video(32, 'skysportsfootball', { ...details, kind: 'highlight' });
  const unreviewed = video(33, sky, { ...details, kind: 'analysis', approved: false });
  const plan = engine.plan(master, [reaction, otherCreator, unreviewed, highlights], [], start, start);
  const block = plan.channels['101'].filter(row => row.start < start + 3600000);
  assert.equal(block[0].block, 'Premier League Highlights & Reaction');
  assert.deepEqual(block.filter(row => row.id).map(row => row.id), [highlights.id, reaction.id]);
  assert.equal(block.at(-1).kind, 'intermission');
});

test('paired daily sports use yesterday’s UK uploads, flagship priority, archive fallback and AAA appointment', () => {
  const midnight = Date.UTC(2026, 10, 30);
  const priorDay = '2026-11-29T08:00:00Z';
  const sky = video(41, 'skysportsfootball', { published: priorDay, kind: 'highlight' });
  const flagship = video(42, 'WWE', { published: priorDay, kind: 'highlight', sportsFlagship: true });
  const dutch = video(43, 'ESPNnl', { published: priorDay, kind: 'highlight' });
  const future = video(44, 'WWE', { published: '2026-11-30T00:03:00Z', kind: 'highlight', sportsFlagship: true });
  const archive = video(45, 'ITVSport', { published: '2026-10-01T00:00:00Z', kind: 'archive' });
  const aaa = video(46, 'WWE', { published: priorDay, aaaReplay: true, duration: 4200 });
  const awayDays = video(47, 'awaydaysfootball', { published: priorDay });
  const clips = [sky, flagship, dutch, future, archive, aaa, awayDays];
  const plan = engine.plan(master, clips, [], midnight, midnight + 3600000, [], { dailySports: true });
  const opening = midnight + 6 * 3600000;
  const one = plan.channels['101'].filter(row => row.start < midnight + DAY);
  const two = plan.channels['102'].filter(row => row.start < midnight + DAY);
  assert.equal(one[0].kind, 'off_air');
  assert.equal(two[0].end, opening);
  assert.equal(one[1].id, flagship.id);
  assert.equal(two[1].id, dutch.id);
  assert.equal(one[2].id, sky.id);
  assert.ok([...one, ...two].some(row => row.id === archive.id));
  assert.ok(![...one, ...two].some(row => row.id === future.id || row.id === awayDays.id));
  const aaaStart = midnight + 17 * 3600000;
  assert.equal(two.find(row => row.start === aaaStart)?.id, aaa.id);
  assert.equal(engine.current(plan, '101', midnight + DAY + 6 * 3600000).id, future.id);
  assert.deepEqual(engine.audit(plan).errors, []);
});

test('closedown ends at 06:00 London time over both clock changes', () => {
  for (const [civil, hours] of [[Date.UTC(2026, 2, 29), 5], [Date.UTC(2026, 9, 25), 7]]) {
    const start = engine.at(civil, 0);
    const plan = engine.plan(master, [], [], start, start, [], { dailySports: true });
    for (const channel of ['101', '102']) {
      const row = plan.channels[channel][0];
      assert.equal(row.kind, 'off_air');
      assert.equal((row.end - row.start) / 3600000, hours);
      assert.equal(engine.parts(row.end).hour, 6);
    }
  }
});

test('subscription mode schedules playable imports and labels older sports fallback as a repeat', () => {
  const start = START + 6 * 3600000;
  const subscribed = { approved: undefined, subscription: true };
  const flags = { dailySports: true, subscriptionMode: true };
  const newest = video(91, 'skysportsfootball', { ...subscribed, published: '2026-11-29T19:00:00Z' });
  const dutch = video(92, 'ESPNnl', { ...subscribed, published: '2026-11-29T19:00:00Z' });
  const older = video(93, 'nhl', { ...subscribed, published: '2026-11-27T19:00:00Z' });
  const rejected = video(94, 'ESPNnl', { ...subscribed, approved: false });
  const today = video(95, 'nhl', { ...subscribed, published: '2026-11-30T01:00:00Z' });
  const plan = engine.plan(master, [newest, dutch, older, rejected, today], [], start, start, [], flags);
  assert.equal(plan.channels['101'][0].id, newest.id);
  assert.equal(plan.channels['102'][0].id, dutch.id);
  const todaySports = [...plan.channels['101'], ...plan.channels['102']].filter(row => row.start < START + DAY);
  assert.ok(todaySports.some(row => row.id === older.id && row.kind === 'repeat'));
  assert.ok(!todaySports.some(row => [rejected.id, today.id].includes(row.id)));
  assert.ok(!engine.eligible(newest, start));
  assert.ok(!engine.eligible({ ...newest, gb: false }, start, true));
  assert.deepEqual(engine.audit(plan).errors, []);
});

test('station idents take four scheduled seconds between videos that fit in full', () => {
  const start = START + 6 * 3600000;
  const clips = [
    video(96, 'skysportsfootball', { kind: 'highlight', duration: 60, published: "2026-11-29T18:00:00Z", sportsFlagship: true }),
    video(97, 'skysportsfootball', { kind: 'highlight', duration: 60, published: "2026-11-29T18:00:00Z", sportsFlagship: true })
  ];
  const config = structuredClone(master);
  for (const channel of config.channels.slice(1)) {
    for (const block of channel.week.Mon) block.enabled = false;
  }
  const flags = { dailySports: true, idents: true };
  const room = engine.plan(config, clips, [], start, start, [], { ...flags, finish: start + 124000 });
  assert.deepEqual(room.channels['101'].map(row => [row.kind, row.end - row.start]),
    [['highlight', 60000], ['ident', 4000], ['highlight', 60000]]);
  assert.deepEqual(engine.audit(room).errors, []);
  const exact = engine.plan(config, clips, [], start, start, [], { ...flags, finish: start + 120000 });
  assert.deepEqual(exact.channels['101'].map(row => [row.kind, row.end - row.start]),
    [['highlight', 60000], ['highlight', 60000]]);
});
