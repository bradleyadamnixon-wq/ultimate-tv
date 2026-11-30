const assert = require('node:assert/strict');
const engine = require('../approved-network.js');
const UTV = require('../broadcast-engine.js');
const register = require('../programme-register.json');
const { DAY } = engine;
const EPOCH = Date.UTC(2026, 10, 30);
const compiled = engine.compile(register);
const { parents, creators, programmes } = compiled;
assert.equal(creators.size, 75);
assert.equal(programmes.size, 564);
assert.equal([...parents.values()].flat().length, 224);
assert.equal([...parents.values()].flat().flatMap(row => row.members).length, 12);
assert.equal(engine.opening(compiled, '401', Date.UTC(2027, 2, 28)), Date.UTC(2027, 2, 28, 8));
assert.equal(engine.opening(compiled, '401', Date.UTC(2027, 9, 31)), Date.UTC(2027, 9, 31, 9));
assert.equal(UTV.at(Date.UTC(2027, 2, 29), 0) - UTV.at(Date.UTC(2027, 2, 28), 0), 23 * 3600000);
assert.equal(UTV.at(Date.UTC(2027, 10, 1), 0) - UTV.at(Date.UTC(2027, 9, 31), 0), 25 * 3600000);

const { name, handle } = compiled.definitions.get('skypl-neville-podcast');
const creator = creators.get(handle);
const make = (suffix, attrs = {}) => ({
  id: 'FIXTURE000' + suffix, handle, channelId: creator.channelId, kind: 'podcast',
  publishedAt: '2026-11-29T23:59:59Z', approvedAt: '2026-11-29T23:59:59Z',
  checkedAt: '2026-11-29T23:59:59Z', duration: 7200, public: true, embeddable: true,
  ageAppropriate: true, uk: true, reviewed: true, matches: ['first'], ...attrs
});
const first = make(1);
assert.equal(engine.eligible(first, EPOCH), true);
for (const attrs of [{ publishedAt: new Date(EPOCH).toISOString() }, { uk: false }, { duration: null },
  { public: false }, { reviewed: false }, { flags: ['suspected-short'] }]) {
  assert.equal(engine.eligible({ ...first, ...attrs }, EPOCH), false);
}
const edition = (id, targetTime, options = {}) => ({ id, targetTime, members: [], ...options });
const definitions = new Map([
  ['first', { id: 'first', handle, name, mode: 'fixed' }],
  ['second', { id: 'second', handle, name: 'Second', mode: 'fixed' }],
  ['classic', { id: 'classic', handle, name: 'A classic', mode: 'sequential_archive' }]
]);
const network = { ...compiled, definitions, programmes: new Map(), blocks: new Map(), parents: new Map([
  ['101:Mon', [edition('first', '20:00'), edition('second', '21:00')]],
  ['102:Mon', [edition('second', '22:00')]],
  ['101:Tue', [edition('first', '06:00', { kind: 'repeat' }), edition('classic', '08:00')]],
  ['101:Wed', [edition('classic', '08:00')]]
]) };
const second = make(2, { matches: ['second'], duration: 10800 });
const episode = (number, suffix) => make(suffix, { duration: 3600, matches: ['classic'],
  sequence: { run: 'one', track: 'classic', position: number, verified: true } });
const result = engine.plan(network, [first, second, episode(1, 3), episode(2, 4)], { firstDay: EPOCH, days: 3 });
const plays = result.channels['101'].filter(row => row.id && row.kind !== 'block_rerun');
assert.deepEqual(plays.map(row => row.id.slice(-1)), ['1','2','1','3','4']);
assert.equal(plays[1].start, EPOCH + 22 * 3600000 + 4000);
assert.equal(plays[1].end, EPOCH + DAY + 3600000 + 4000);
assert.equal(plays[1].broadcastDate, '2026-11-30');
assert.equal(plays[2].start, EPOCH + DAY + 6 * 3600000);
assert.equal(plays[2].catchup, true);
assert.equal(result.channels['102'].some(row => row.id), false);
assert.equal(result.channels['101'].find(row => row.kind === 'ident').end - plays[0].end, 4000);
assert.equal(engine.plan(network, [episode(2, 4)], { firstDay: EPOCH, days: 3 }).ledger.length, 0);
assert.deepEqual(engine.plan(network, [first, second, episode(1, 3), episode(2, 4)], { firstDay: EPOCH, days: 3 }), result);
const tooLong = { ...second, duration: 9 * 3600 };
assert.equal(engine.plan(network, [first, tooLong], { firstDay: EPOCH, days: 1 }).ledger.length, 1);

const archiveDef = { id: 'vault', handle, channel: '101', name: 'Vault', mode: 'archive' };
const archiveNetwork = { ...network, parents: new Map(), programmes: new Map([['vault', archiveDef]]) };
const vault = make(5, { matches: ['vault'], duration: 1800 });
const archive = engine.plan(archiveNetwork, [vault], { firstDay: EPOCH, days: 3 }).channels['101'].filter(row => row.id);
assert.equal(archive[0].kind, 'archive');
assert.equal(archive.length, 3);
assert.ok(archive.slice(1).every(row => row.kind === 'archive_repeat'));
assert.equal(new Set(archive.map(row => row.broadcastDate)).size, archive.length);

const tna = creators.get('tnawrestling');
assert.ok(tna);
const [marathon] = engine.candidates(compiled, { creators: [{ handle: tna.handle, channelId: tna.channelId,
  videos: [{ id: 'FIXTURE0008', duration: 'PT9H', title: 'IMPACT Archive Marathon', embeddable: true }]
}] });
assert.equal(marathon.kind, 'marathon');
assert.ok(marathon.matches.includes('tna-marathons'));
assert.ok(!marathon.matches.includes('tna-sunday'));
console.log('PASS approved register, midnight lock, DST, no truncation, reset, repeats, sequences, overlap, eligibility and marathon classification');

const nhl = creators.get('nhl');
const highlight = {
  id: 'FIXTURE0006',
  snippet: { channelId: nhl.channelId, publishedAt: '2026-11-29T21:00:00Z',
    title: 'Oilers vs Ducks | NHL Game Highlights', liveBroadcastContent: 'none' },
  status: { privacyStatus: 'public', uploadStatus: 'processed', embeddable: true },
  contentDetails: { duration: 'PT9M' }
};
const checkedAt = '2026-11-29T23:00:00Z';
const classify = (item, owner = nhl) => engine.classifyUpload(compiled, owner, item, checkedAt);
const qualified = classify(highlight);
assert.ok(engine.cleared(qualified));
assert.ok(qualified.matches.includes('nhl-breakfast'));
assert.equal(qualified.reviewed, false);
for (const details of [{ duration: null }, { regionRestriction: { blocked: ['GB'] } },
  { contentRating: { ytRating: 'ytAgeRestricted' } }]) {
  assert.equal(classify({ ...highlight, contentDetails: { ...highlight.contentDetails, ...details } }).disposition, 'excluded');
}
assert.equal(engine.cleared(classify({ ...highlight,
  snippet: { ...highlight.snippet, title: 'NHL Highlights Watchalong' } })), false);
const hockeyGuy = creators.get('thehockeyguy');
const gameReview = classify({ ...highlight, id: 'FIXTURE0007',
  snippet: { ...highlight.snippet, channelId: hockeyGuy.channelId, title: 'NHL Game Reviews — Tuesday' } }, hockeyGuy);
assert.ok(gameReview.matches.includes('nhl-breakfast'));
const hundred = creators.get('thehundred');
const seasonal = classify({ ...highlight, id: 'FIXTURE0009',
  snippet: { ...highlight.snippet, channelId: hundred.channelId, title: 'The Hundred | Match Highlights' } }, hundred);
assert.ok(seasonal.matches.includes('the-hundred-tonight'));
const onAir = engine.plan(compiled, [qualified, gameReview, seasonal], { firstDay: EPOCH, days: 1 }).channels['101'];
const breakfast = onAir.filter(row => row.programmeId === 'nhl-breakfast' && !row.catchup);
assert.deepEqual(breakfast.map(row => row.id), [qualified.id, gameReview.id]);
assert.ok(!onAir.some(row => row.id === seasonal.id));
const summerDay = Date.UTC(2026, 7, 10);
const tournament = engine.compile({ ...register, activeOccurrences: [{ id: 'the-hundred-tonight', broadcastDate: '2026-08-10' }] });
const summerCandidate = { ...seasonal, publishedAt: '2026-08-09T16:00:00Z',
  approvedAt: '2026-08-09T17:00:00Z', checkedAt: '2026-08-09T17:00:00Z' };
assert.ok(engine.plan(tournament, [summerCandidate], { firstDay: summerDay, days: 1 }).channels['101']
  .some(row => row.id === seasonal.id && row.programmeId === 'the-hundred-tonight'));
assert.ok(!engine.plan(compiled, [seasonal], { firstDay: EPOCH, days: 7, proxy: true }).ledger
  .some(row => row.id === seasonal.id));
assert.equal(engine.plan(compiled, [], { firstDay: EPOCH, days: 1 }).unavailable.some(row =>
  row.id === 'the-hundred-tonight' && row.reason.includes('Seasonal')), true);
const resumed = engine.plan(network, [episode(2, 4)], { firstDay: EPOCH + DAY, days: 2,
  episodeHistory: { 'classic:classic:one': { next: 2, broadcastDate: '2026-11-30' } } });
assert.deepEqual(resumed.channels['101'].filter(row => row.id && row.kind !== 'block_rerun').map(row => row.id), ['FIXTURE0004']);
console.log('PASS programme-rule qualification, automatic NHL and seasonal selection, metadata restrictions and saved episode progression');

const sunday = Date.UTC(2026, 10, 29);
const sundayCheck = '2026-11-29T19:00:00Z';
const yesterday = classify({ ...highlight,
  snippet: { ...highlight.snippet, publishedAt: '2026-11-28T23:59:59Z' }
});
const bootstrap = { ...yesterday, checkedAt: sundayCheck, approvedAt: sundayCheck, admissionCutoff: sunday };
assert.equal(engine.eligible(bootstrap, sunday), true);
assert.equal(engine.eligible({ ...bootstrap, publishedAt: '2026-11-29T00:00:00Z' }, sunday), false);
assert.equal(engine.eligible({ ...bootstrap, uk: false }, sunday), false);
assert.equal(engine.eligible({ ...bootstrap, clearance: undefined, reviewed: true }, sunday), true);
assert.equal(engine.eligible({ ...bootstrap, admissionCutoff: null }, sunday), false);
assert.ok(engine.plan(compiled, [bootstrap], { firstDay: sunday, days: 1 }).channels['101'].some(row =>
  row.programmeId === 'nhl-breakfast' && row.broadcastDate === '2026-11-29'));
console.log('PASS same-day bootstrap preserves UK Midnight Lock and metadata restrictions');

const reserved = { id: 'reserved', handle, channel: '101', name: 'Reserved feature', mode: 'fixed_premiere' };
const protectedSchedule = { ...archiveNetwork,
  definitions: new Map([['vault', archiveDef], ['reserved', reserved]]),
  parents: new Map([['101:Mon', [edition('reserved', '14:00')]]]) };
const reservedEdition = { ...vault, matches: ['vault', 'reserved'] };
const spareEdition = make(9, { matches: ['reserved'], duration: 1800 });
const withSpare = engine.plan(protectedSchedule, [reservedEdition, spareEdition], { firstDay: EPOCH, days: 1 });
assert.equal(withSpare.ledger[0].programmeId, 'vault');
assert.ok(withSpare.ledger.some(row => row.id === spareEdition.id && row.programmeId === 'reserved'));
const withoutSpare = engine.plan(protectedSchedule, [reservedEdition], { firstDay: EPOCH, days: 1 });
assert.equal(withoutSpare.ledger[0].programmeId, 'reserved');
console.log('PASS gap filling uses surplus editions and protects the sole flagship edition');

const scheduledBlock = { id: 'feature-block', name: 'Feature Block', channel: '201', sources: [handle] };
const rerunNetwork = { ...network, programmes: new Map(), blocks: new Map([[scheduledBlock.id, scheduledBlock]]),
  definitions: new Map([[scheduledBlock.id, scheduledBlock]]),
  parents: new Map([['201:Mon', [edition(scheduledBlock.id, '10:00', { kind: 'block', targetEnd: '11:00' }),
    edition(scheduledBlock.id, '14:00', { kind: 'repeat', targetEnd: '15:00' })]]]) };
const editions = [make(6, { matches: [scheduledBlock.id], duration: 600 }),
  make(7, { matches: [scheduledBlock.id], duration: 900 })];
const repeated = engine.plan(rerunNetwork, editions, { firstDay: EPOCH, days: 1 }).ledger;
assert.deepEqual(repeated.filter(row => row.kind === 'block_rerun').map(row => row.id), editions.map(row => row.id));
assert.equal(repeated[2].start, EPOCH + 14 * 3600000);
assert.equal(repeated[3].start - repeated[2].end, 4000);
assert.ok(repeated.filter(row => row.kind === 'block_rerun').every(row => row.catchup && !row.progression));
const tight = { ...rerunNetwork, parents: new Map([['201:Mon', [
  edition(scheduledBlock.id, '10:00', { kind: 'block', targetEnd: '11:00' }),
  edition(scheduledBlock.id, '14:00', { kind: 'repeat', targetEnd: '14:15' })
]]]) };
const tightPlan = engine.plan(tight, editions, { firstDay: EPOCH, days: 1 });
assert.equal(tightPlan.ledger.some(row => row.kind === 'block_rerun' && row.start === EPOCH + 14 * 3600000), false);
assert.ok(tightPlan.unavailable.some(row => row.id === scheduledBlock.id));
assert.ok(tightPlan.ledger.some(row => row.kind === 'block_rerun' && row.start > EPOCH + 14 * 3600000));
console.log('PASS block reruns preserve lineup, idents, scheduling windows and progression');

const league = compiled.definitions.get('skypl-highlights');
const leagueSource = creators.get(league.handle);
const football = (suffix, publishedAt) => make(suffix, {
  matches: [league.id], kind: 'highlight', handle: league.handle, channelId: leagueSource.channelId,
  publishedAt, checkedAt: sundayCheck, approvedAt: sundayCheck, clearance: 'programme-rule', admissionCutoff: sunday
});
const fridayMatch = football(5, '2026-11-27T21:00:00Z');
const saturdayMatch = football(9, '2026-11-28T22:00:00Z');
const sundayPlan = engine.plan(compiled, [
  fridayMatch, saturdayMatch, football(7, '2026-11-29T00:00:00Z'), football(8, '2026-11-25T22:00:00Z')
], { firstDay: sunday, days: 1 });
const matchAirings = sundayPlan.channels['101'].filter(row => row.id);
assert.deepEqual(matchAirings.slice(0, 2).map(row => row.id), [saturdayMatch.id, fridayMatch.id]);
assert.ok(matchAirings.some(row => row.id === fridayMatch.id));
assert.ok(matchAirings.every(row => [fridayMatch.id, saturdayMatch.id].includes(row.id)));
console.log('PASS Sports 1 uses Saturday and Friday highlights in its Sunday gaps without bypassing Midnight Lock');

const chase = creators.get('thechase');
const chaseRound = classify({ ...highlight, id: 'FIXTURE0020',
  snippet: { ...highlight.snippet, channelId: chase.channelId, title: 'Can anyone beat the Chaser? | The Chase' } }, chase);
assert.ok(engine.cleared(chaseRound));
assert.ok(!chaseRound.matches.includes('quiz-time'));
assert.ok(engine.effectiveMatches(compiled, chaseRound).includes('quiz-time'));
const quiz = engine.plan(compiled, [chaseRound], { firstDay: EPOCH, days: 1 }).ledger.find(row =>
  row.reservation?.id === 'quiz-time');
assert.equal(quiz.id, chaseRound.id);
assert.equal(quiz.start, UTV.at(EPOCH, 16 * 60));

const team = creators.get('timeteamclassics');
const archaeologicalEpisode = {
  ...highlight, id: 'FIXTURE0021', contentDetails: { duration: 'PT47M' },
  snippet: { ...highlight.snippet, channelId: team.channelId, title: 'Lost Pottery Factory | Time Team – S6 EP1' }
};
const excavation = classify(archaeologicalEpisode, team);
assert.ok(engine.cleared(excavation));
assert.equal(excavation.sequence.position, 1);
const teamDef = compiled.definitions.get('time-team-classics');
assert.equal(teamDef.mode, 'fixed_archive');
assert.ok(engine.supports(excavation, teamDef, compiled));
assert.ok(!engine.supports({ ...excavation, duration: 14400, kind: 'compilation' }, teamDef, compiled));
assert.ok(!engine.supports({ ...excavation, duration: 45 }, teamDef, compiled));

const nitro = compiled.definitions.get('wcw-nitro');
const bios = compiled.definitions.get('bios-rtw');
const paired = (def, id, originalBroadcastAt) => make(1, {
  id, handle: def.handle, channelId: creators.get(def.handle).channelId, matches: [def.id], duration: 3600,
  kind: 'episode', originalBroadcastAt, sequence: { run: def.id, track: 'current', position: 1, verified: true }
});
const wcw = paired(nitro, 'FIXTURE0022', '1995-09-04');
const wrongReview = paired(bios, 'FIXTURE0023', '1995-09-11');
const rightReview = paired(bios, 'FIXTURE0024', '1995-09-04');
const mondayWar = engine.plan(compiled, [wcw, wrongReview, rightReview], { firstDay: EPOCH, days: 1 });
assert.deepEqual(mondayWar.ledger.filter(row => row.reservation?.id === 'monday-night-war').map(row => row.id),
  [wcw.id, rightReview.id]);
assert.ok(!engine.plan(compiled, [wcw, wrongReview], { firstDay: EPOCH, days: 1 }).ledger.some(row => row.id === wrongReview.id));

const wrestlingNews = compiled.definitions.get('cultaholic-breakfast');
assert.equal(engine.maxAgeHours(compiled, wrestlingNews), 48);
assert.equal(engine.maxAgeHours(compiled, teamDef), null);
assert.equal(engine.maxAgeHours({ ...compiled, register: { ...compiled.register,
  programmingFreshnessHours: { 'cultaholic-breakfast': 24 } } }, wrestlingNews), 24);
assert.equal(engine.fresh(compiled, wrestlingNews, { publishedAt: '2026-11-26T22:00:00Z' }, EPOCH), false);
console.log('PASS inherited quiz matching, chronological Time Team formats, original-date pairing and configurable freshness');

const actualNitroCompilation = { ...wcw, kind: 'episode', duration: 5250,
  title: 'FULL EPISODE: Nitro’s best singles matches of 2000 | WCW Monday Nitro, Jan. 1, 2001' };
assert.ok(!engine.supports(actualNitroCompilation, nitro, compiled));
console.log('PASS the Nitro recap observed in the Monday device audit cannot fill the chronological appointment');

const flagshipNetwork = { ...protectedSchedule, parents: new Map([
  ['101:Tue', [edition('reserved', '14:00', { kind: 'premiere_or_archive' })]]
]) };
const anotherArchiveEdition = make(7, { matches: ['vault'], duration: 1800 });
const protectedTomorrow = engine.plan(flagshipNetwork, [reservedEdition, anotherArchiveEdition],
  { firstDay: EPOCH, days: 2 });
assert.ok(protectedTomorrow.ledger.some(row => row.id === anotherArchiveEdition.id && row.broadcastDate === '2026-11-30'));
assert.ok(!protectedTomorrow.ledger.some(row => row.id === reservedEdition.id && row.broadcastDate === '2026-11-30'));
assert.ok(protectedTomorrow.ledger.some(row => row.id === reservedEdition.id && row.broadcastDate === '2026-12-01' &&
  row.reservation?.id === 'reserved'));

const wrongNumber = { ...excavation, id: 'FIXTURE0030',
  sequence: { ...excavation.sequence, position: 3 } };
const earlierRun = engine.plan(compiled, [excavation, wrongNumber], { firstDay: EPOCH, days: 2 });
assert.ok(earlierRun.ledger.some(row => row.id === excavation.id));
assert.ok(!earlierRun.ledger.some(row => row.id === wrongNumber.id));
console.log('PASS next-day flagship protection and sequential episodes do not skip a missing predecessor');

const alreadyAired = result.channels['101'].find(row => row.id === first.id);
const frozenNight = engine.plan(network, [second], { firstDay: EPOCH, days: 1,
  frozen: { '2026-11-30': { '101': [alreadyAired] } } });
assert.deepEqual(frozenNight.channels['101'].find(row => row.id === first.id), alreadyAired);
assert.ok(frozenNight.channels['101'].filter(row => row.id !== first.id).every(row => row.start >= alreadyAired.end ||
  row.kind === 'off_air'));
const mlw = compiled.definitions.get('mlw-fusion');
const itemMlw = { ...first, id: 'FIXTURE0091', handle: mlw.handle, channelId: creators.get(mlw.handle).channelId,
  matches: [mlw.id], duration: 660, kind: 'event replay', title: 'MLW Fusion: Full match' };
assert.equal(engine.supports(itemMlw, mlw, compiled), false);
assert.equal(engine.supports({ ...itemMlw, duration: 3000, kind: 'episode', title: 'MLW Fusion Full Episode' }, mlw, compiled), true);
console.log('PASS frozen programme continuity and ordinary MLW matches cannot fill the commissioned episode');
