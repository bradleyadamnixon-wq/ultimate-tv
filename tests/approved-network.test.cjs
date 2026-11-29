const assert = require('node:assert/strict');
const engine = require('../approved-network.js');
const UTV = require('../broadcast-engine.js');
const register = require('../programme-register.json');
const { EPOCH, DAY } = engine;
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
const result = engine.plan(network, [first, second, episode(1, 3), episode(2, 4)], { days: 3 });
const plays = result.channels['101'].filter(row => row.id);
assert.deepEqual(plays.map(row => row.id.slice(-1)), ['1','2','1','3','4']);
assert.equal(plays[1].start, EPOCH + 22 * 3600000 + 4000);
assert.equal(plays[1].end, EPOCH + DAY + 3600000 + 4000);
assert.equal(plays[1].broadcastDate, '2026-11-30');
assert.equal(plays[2].start, EPOCH + DAY + 6 * 3600000);
assert.equal(plays[2].catchup, true);
assert.equal(result.channels['102'].some(row => row.id), false);
assert.equal(result.channels['101'].find(row => row.kind === 'ident').end - plays[0].end, 4000);
assert.equal(engine.plan(network, [episode(2, 4)], { days: 3 }).ledger.length, 0);
assert.deepEqual(engine.plan(network, [first, second, episode(1, 3), episode(2, 4)], { days: 3 }), result);
const tooLong = { ...second, duration: 9 * 3600 };
assert.equal(engine.plan(network, [first, tooLong], { days: 1 }).ledger.length, 1);

const archiveDef = { id: 'vault', handle, channel: '101', name: 'Vault', mode: 'archive' };
const archiveNetwork = { ...network, parents: new Map(), programmes: new Map([['vault', archiveDef]]) };
const vault = make(5, { matches: ['vault'], duration: 1800 });
const archive = engine.plan(archiveNetwork, [vault], { days: 3 }).channels['101'].filter(row => row.id);
assert.deepEqual(archive.map(row => row.kind), ['archive', 'archive_repeat', 'archive_repeat']);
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
