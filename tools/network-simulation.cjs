const assert = require('node:assert/strict');
const fs = require('node:fs');
const time = require('../broadcast-engine.js');
const path = require('node:path');
const engine = require('../approved-network.js');
const register = require('../programme-register.json');
const network = engine.compile(register);
const [, , researchPath, simulationPath, output] = process.argv;
if (!researchPath || !simulationPath || !output) throw Error('Supply the research export, preliminary simulation and output directory.');
const research = JSON.parse(fs.readFileSync(researchPath));
const preliminary = JSON.parse(fs.readFileSync(simulationPath));
if (research.creators.length !== 75 || preliminary.registerVersion !== '0.18' && preliminary.registerVersion !== '0.17') {
  throw Error('Unexpected research or simulation source.');
}
const videos = engine.candidates(network, research);
const firstDay = Date.UTC(2026, 10, 30);
const { channels, ledger, unavailable, deferred } = engine.plan(network, videos, { firstDay, proxy: true });
const production = engine.plan(network, videos, { firstDay });
const file = name => path.join(output, name);
fs.mkdirSync(output, { recursive: true });
// Seed IDs are hints for first-run metadata verification, never release approvals.
const bootstrapVideoIds = {};
for (const creator of research.creators) {
  const handle = creator.handle.toLowerCase();
  const pool = videos.filter(v => v.handle === handle && v.disposition !== 'excluded' && v.matches.length);
  pool.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.id.localeCompare(b.id));
  const selected = new Set();
  for (const programme of new Set(pool.flatMap(v => v.matches))) {
    for (const row of pool.filter(v => v.matches.includes(programme)).slice(0, 4)) selected.add(row.id);
  }
  for (const row of pool) {
    if (selected.size >= 16) break;
    selected.add(row.id);
  }
  if (selected.size) bootstrapVideoIds[handle] = [...selected].slice(0, 32);
}

const uploadsPlaylists = Object.fromEntries(research.creators
  .filter(row => row.uploadsPlaylistId).map(row => [row.handle.toLowerCase(), row.uploadsPlaylistId]));
const researchThrough = Object.fromEntries(research.creators.flatMap(row => {
  const dates = row.videos.map(video => video.publishedAt).filter(date => Number.isFinite(Date.parse(date))).sort();
  return dates.length ? [[row.handle.toLowerCase(), dates.at(-1)]] : [];
}));
const counts = {};
const seen = new Map();
const byId = new Map(videos.map(v => [v.id, v]));
for (const rows of Object.values(channels)) {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    assert.ok(row.start < row.end);
    if (i > 0) assert.equal(rows[i - 1].end, row.start);
    if (!row.id) continue;
    const item = byId.get(row.id);
    const day = Date.parse(row.broadcastDate);
    assert.ok(Date.parse(item.publishedAt) < time.at(day, 0));
    assert.ok(row.start < time.at(day + engine.DAY, 0));
    assert.equal(row.end - row.start, item.duration * 1000);
    assert.ok(row.end <= engine.opening(network, row.channel, day + engine.DAY));
    for (const identity of new Set([row.id, row.identity])) {
      const intervals = seen.get(identity) || [];
      assert.ok(intervals.every(previous => previous.end <= row.start || previous.start >= row.end));
      intervals.push(row);
      seen.set(identity, intervals);
    }
  }
}
const seconds = rows => rows.reduce((total, row) => total + (row.end - row.start) / 1000, 0);
for (const [number, rows] of Object.entries(channels)) {
  const actualWeek = rows.filter(row => row.start < production.finish);
  const airing = actualWeek.filter(row => row.id);
  const seen = new Set();
  const repeated = airing.filter(row => {
    const prior = seen.has(row.identity);
    seen.add(row.identity);
    return prior;
  });
  const eligibleRows = production.channels[number].filter(row => row.start < production.finish);
  counts[number] = {
    programmeSeconds: seconds(airing), archiveSeconds: seconds(airing.filter(row => row.kind === 'archive')),
    multicastRepeatSeconds: seconds(repeated), catchUpSeconds: seconds(airing.filter(row => row.catchup)),
    marathonSeconds: seconds(airing.filter(row => row.kind === 'marathon')),
    identSeconds: seconds(actualWeek.filter(row => ['intermission', 'ident'].includes(row.kind))),
    unavailableTargets: unavailable.filter(row => row.channel === number).length,
    deferredTargets: deferred.filter(row => row.channel === number).length,
    onAirCoveragePct: Number((100 * seconds(airing) / seconds(actualWeek.filter(row => row.kind !== 'off_air'))).toFixed(1)),
    clearedProgrammeSeconds: seconds(eligibleRows.filter(row => row.id)),
    clearedIdentSeconds: seconds(eligibleRows.filter(row => ['ident', 'intermission'].includes(row.kind))),
    clearedUnavailableTargets: production.unavailable.filter(row => row.channel === number).length
  };
}
const validation = { rawVideos: research.creators.flatMap(c => c.videos).length,
  researchedCreators: research.creators.length, candidateVideos: videos.length,
  associatedCandidates: videos.filter(v => v.matches.length).length,
  excludedCandidates: videos.filter(v => v.disposition === 'excluded').length,
  preliminaryReservations: preliminary.reservations.length,
  preliminaryGapWindows: preliminary.gapWindows.length, preliminaryArchiveCandidates: preliminary.archiveCandidates.length,
  broadcasts: ledger.length };
fs.writeFileSync(file('network-catalogue.json'), JSON.stringify({
  schema: 'ultimate-tv-network-catalogue-v1', sourceCompletedAt: research.completedAt,
  uploadsPlaylists, researchThrough, bootstrapVideoIds, videos: []
}) + '\n');
fs.writeFileSync(file('classified-catalogue.json'), JSON.stringify(videos, null, 2) + '\n');
fs.writeFileSync(file('simulation.json'), JSON.stringify({
  start: '2026-11-30', end: '2026-12-06', kind: 'research proxy; not cleared or playback-tested',
  validation, counts, unavailable, deferred, channels, strictUnavailable: production.unavailable
}, null, 2) + '\n');
const heading = '| Channel | Video h | Archive h | Repeats h | Marathon h | Ident h | Coverage | Unavailable targets | Deferred | Cleared video h |';
const hours = n => (n / 3600).toFixed(1);
fs.writeFileSync(file('simulation.md'), '# Approved network simulation · 30 November to 6 December 2026\n\n' +
  'The scheduling engine ran against the frozen research export. Proxy rows estimate what could fit after title/source matching and metadata filtering. They have no broadcast approval. The cleared column shows the strict playback-eligibility run.\n\n' +
  heading + '\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n' +
  Object.entries(counts).map(([n, c]) => '| ' + [n, hours(c.programmeSeconds), hours(c.archiveSeconds), hours(c.multicastRepeatSeconds),
    hours(c.marathonSeconds), hours(c.identSeconds), c.onAirCoveragePct + '%', c.unavailableTargets,
    c.deferredTargets, hours(c.clearedProgrammeSeconds)].join(' | ') + ' |').join('\n') +
  '\n\nCoverage is measured during operating hours. Repeats include catch-up. The proxy counts include nested members that could not be filled. The JSON also lists strict-run unavailable targets, including conditional events awaiting approval. No actual YouTube playback was tested by this simulation.\n');
console.log(JSON.stringify({ validation, counts }, null, 2));
