const assert = require('node:assert/strict');
const fs = require('node:fs');
const engine = require('../approved-network.js');
const time = require('../broadcast-engine.js');
const audit = require('../schedule-audit.js');
const register = require('../programme-register.json');

const [, , researchPath, output] = process.argv;
if (!researchPath || !output) throw Error('Usage: node tools/editorial-regression-week.cjs RESEARCH_JSON OUTPUT_JSON');
const research = JSON.parse(fs.readFileSync(researchPath));
const network = engine.compile(register);
const descriptions = new Map(research.creators.flatMap(source => source.videos.map(video => [video.id, video.description])));
const catalogue = engine.candidates(network, research).map(candidate => {
  const row = engine.classifyEvidence(network, candidate, descriptions.get(candidate.id));
  return { ...row, matches: engine.effectiveMatches(network, row) };
});
const firstDay = Date.UTC(2026, 10, 30);
const plan = engine.plan(network, catalogue, { firstDay, proxy: true, days: 7 });
const byId = new Map(catalogue.map(row => [row.id, row]));
const emissions = new Map();
for (const timeline of Object.values(plan.channels)) {
  for (const [i, row] of timeline.entries()) {
    if (i) assert.equal(timeline[i - 1].end, row.start);
    if (row.kind === 'ident') assert.equal(row.end - row.start, 4000);
    if (!row.id) continue;
    const civil = Date.parse(row.broadcastDate);
    const candidate = byId.get(row.id);
    const definition = network.definitions.get(row.programmeId);
    assert.ok(engine.eligible(candidate, time.at(civil, 0), true));
    assert.ok(engine.supports(candidate, definition, network));
    assert.ok(engine.fresh(network, definition, candidate, row.start));
    assert.ok(engine.seasonActive(network, definition, row.broadcastDate));
    assert.doesNotMatch(row.programmeId, /hundred/);
    assert.equal(row.end - row.start, 1000 * candidate.duration);
    assert.ok(row.start < time.at(civil + engine.DAY, 0));
    assert.ok(row.end <= engine.opening(network, row.channel, civil + engine.DAY));
    for (const identity of new Set([row.id, row.identity || row.id])) {
      const seen = emissions.get(identity) || [];
      assert.ok(seen.every(item => row.start >= item.end || row.end <= item.start), 'overlapping duplicate');
      seen.push(row);
      emissions.set(identity, seen);
    }
  }
}
const days = Array.from({ length: 7 }, (_, i) => audit.build({
  civil: firstDay + i * engine.DAY, plan, register, network, catalogue, opening: engine.opening,
  eligible: (row, cutoff) => engine.eligible(row, cutoff, true), engine: 'research-proxy-seasonal-gates'
}));
assert.equal(days.flatMap(day => day.stations.flatMap(station => station.reservations)).length, 236);
const tournament = days.flatMap(day => day.stations.flatMap(station => station.reservations))
  .filter(row => row.programmeId === 'the-hundred-tonight');
assert.equal(tournament.length, 7);
assert.ok(tournament.every(row => row.outcome === 'inactive'));
const summary = register.channels.map(({ number, name }) => {
  const reports = days.flatMap(day => day.stations.filter(station => station.channel === number)).map(station => station.summary);
  const sum = field => reports.reduce((count, row) => count + (row[field] || 0), 0);
  const active = sum('commissionedReservations') - sum('inactive');
  return { channel: number, name, active, fulfilled: sum('fulfilled'), inactive: sum('inactive'),
    scheduledHours: +sum('programmingHoursWithinOperatingDay').toFixed(2),
    airtimePercent: +(100 * sum('programmingHoursWithinOperatingDay') / sum('operatingHours')).toFixed(1) };
});
fs.writeFileSync(output, JSON.stringify({ schema: 'ultimate-tv-seasonal-release-regression-v1',
  scope: '7-day research proxy with production seasonal gates. Does not establish live playback eligibility.',
  start: '2026-11-30', end: '2026-12-06', candidateCount: catalogue.length, summary, days }, null, 2) + '\n');
console.table(summary);
