const fs = require('node:fs');
const engine = require('../approved-network.js');
const register = require('../programme-register.json');

const [, , cataloguePath, schedulePath] = process.argv;
if (!cataloguePath) throw Error('Usage: node tools/replay-audit-catalogue.cjs CATALOGUE_JSON [SCHEDULE_JSON]');
const catalogue = JSON.parse(fs.readFileSync(cataloguePath, 'utf8'));
if (catalogue.schema !== 'ultimate-tv-audit-catalogue-v1' || catalogue.registerVersion !== register.version ||
    !catalogue.replay?.settings || !Array.isArray(catalogue.replay.scheduledVideos)) {
  throw Error('Expected an audit catalogue with complete replay inputs and a matching programme register.');
}
const { scheduledVideos, settings, activeOccurrences, programmingFreshnessHours } = catalogue.replay;
const network = engine.compile({ ...register, activeOccurrences, programmingFreshnessHours });
const plan = engine.plan(network, scheduledVideos, settings);
if (!schedulePath) {
  process.stdout.write(JSON.stringify(plan, null, 2) + '\n');
} else {
  const schedule = JSON.parse(fs.readFileSync(schedulePath, 'utf8'));
  const day = schedule.days?.find(row => row.broadcastDate === catalogue.broadcastDate);
  if (day?.scheduleRevision !== catalogue.scheduleRevision) throw Error('The schedule and catalogue revisions differ.');
  const scopeStart = Date.parse(day.midnightLockCutoff);
  const UTV = require('../broadcast-engine.js');
  const scopeEnd = UTV.at(UTV.civil(scopeStart) + engine.DAY, 0);
  const timestamp = value => new Date(value).toISOString();
  const differences = [];
  for (const station of day.stations) {
    const expected = station.timeline.map(row => [row.videoId, row.status, row.generatedStart, row.generatedEnd]);
    const actual = plan.channels[station.channel].filter(row => row.kind === 'off_air' ?
      row.end > scopeStart && row.start < scopeEnd : row.broadcastDate === day.broadcastDate)
      .map(row => [row.id, row.kind, timestamp(row.start), timestamp(row.end)]);
    if (JSON.stringify(expected) !== JSON.stringify(actual)) differences.push(station.channel);
  }
  console.log(JSON.stringify({ compared: day.stations.map(row => row.channel), differences }));
  process.exitCode = differences.length ? 1 : 0;
}
