const fs = require('node:fs');
const path = require('node:path');
const time = require('../broadcast-engine.js');
const engine = require('../approved-network.js');
const audit = require('../schedule-audit.js');
const register = require('../programme-register.json');

const [, , input, output, date = '2026-11-30', priorDays = '0'] = process.argv;
if (!input || !output) throw Error('Usage: node tools/editorial-audit-replay.cjs RESEARCH_JSON REPORT_JSON [YYYY-MM-DD] [PRIOR_DAYS]');
const civil = Date.parse(date);
if (!Number.isFinite(civil)) throw Error('Invalid date.');
const research = JSON.parse(fs.readFileSync(input));
const network = engine.compile(register);
if (!research.creators?.every(creator => Array.isArray(creator.videos))) throw Error('Expected raw creator research export.');
const def = Object.fromEntries(network.creators);
const candidates = engine.candidates(network, research);
const descriptions = new Map(research.creators.flatMap(source => source.videos.map(video => [video.id, video.description])));
const catalogue = candidates.map(candidate => {
  const row = engine.classifyEvidence?.(network, candidate, descriptions.get(candidate.id)) || candidate;
  return { ...row, matches: engine.effectiveMatches ? engine.effectiveMatches(network, row) : row.matches };
});
const warmup = Number(priorDays);
if (!Number.isInteger(warmup) || warmup < 0 || warmup > 14) throw Error('Prior days must be between zero and 14.');
const plan = engine.plan(network, catalogue, { firstDay: civil - warmup * engine.DAY,
  visibleFrom: civil, proxy: true, days: warmup + 1 });
const snapshot = audit.build({ civil, plan, register, network, catalogue, opening: engine.opening,
  eligible: (row, cutoff) => engine.eligible(row, cutoff, true), engine: 'research-proxy', preparedAt: null });
const summary = snapshot.stations.map(({ channel, name, timeline, summary: s }) => ({
  channel, name, active: s.commissionedReservations - s.inactive, fulfilled: s.fulfilled,
  coveragePercent: +(100 * s.programmingHoursWithinOperatingDay / s.operatingHours).toFixed(1),
  airings: timeline.filter(row => row.videoId).length,
  uniqueVideos: s.uniqueVideos
}));
const report = { schema: 'ultimate-tv-editorial-proxy-v1', date, priorDays: warmup, input: path.basename(input),
  limitations: ['Raw research playback status and audience suitability are incomplete.',
    'This is a comparative scheduler replay on the same research input, not the actual device schedule or broadcast approval.'],
  sourceCount: Object.keys(def).length, summary, snapshot };
fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.table(summary);
