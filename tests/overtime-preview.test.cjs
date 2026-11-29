const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const master = require('../master-programming.json');

test('preview closes down, displays a pending update, then keeps the daily lineup on reload', async () => {
  const day = Date.UTC(2026, 10, 30);
  const key = 'ultimate-tv-broadcast-v2';
  let now = day + 5.5 * 3600000;
  const archive = {
    id: 'TEST0000080', handle: 'ITVSport', title: 'Fictional archive programme',
    checked: day, published: '2026-10-01T00:00:00Z', duration: 3600,
    public: true, embeddable: true, gb: true, ageRestricted: false, state: 'none'
  };
  const storage = new Map([[key, JSON.stringify({
    videos: { [archive.id]: archive },
    review: { [archive.id]: { kind: 'archive', approved: true } }
  })]]);
  let check;
  const pendingRequest = new Promise((resolve, reject) => { check = reject; });
  let saved;
  let play;
  const makePreview = connected => {
    const listeners = new Map(), intervals = new Map();
    const context = vm.createContext({
      Date: class extends Date { static now() { return now; } },
      structuredClone, localStorage: {
        getItem: name => storage.get(name),
        setItem: (name, value) => storage.set(name, value)
      },
      document: {
        hidden: false,
        addEventListener: (name, handler) => listeners.set(name, handler),
        getElementById: () => null
      },
      fetch: async () => ({ ok: true, json: async () => structuredClone(master) }),
      setInterval: (callback, ms) => { intervals.set(ms, callback); return ms; },
      clearInterval: id => intervals.delete(id)
    });
    for (const file of ['broadcast-engine.js', 'programme-catalogue.js', 'broadcast-ui.js']) {
      vm.runInContext(readFileSync(join(__dirname, '..', file), 'utf8'), context);
    }
    const ui = vm.runInContext('Broadcast', context);
    const init = ui.init({
      escape: value => String(value ?? ''), history: () => ({}), page: () => 'TV Guide',
      render() {}, notice() {},
      cachedVideos: () => [{ ...archive, id: 'TEST0000081', source: 'api',
        channelId: 'UCabcdefghijklmnopqrstuv', title: 'Fictional imported candidate' }],
      connected: () => connected, request: () => pendingRequest,
      play: programme => { play = programme; }
    });
    return {
      init,
      guide: () => ui.render('TV Guide'),
      tick: () => intervals.get(15000)(),
      tune: n => listeners.get('click')({ target: {
        closest: () => ({ dataset: { broadcast: 'tune', value: n } })
      } })
    };
  };
  const preview = makePreview(true);
  await preview.init;
  const imported = JSON.parse(storage.get(key));
  assert.equal(imported.videos.TEST0000081.title, 'Fictional imported candidate');
  assert.equal(imported.review.TEST0000081, undefined);
  assert.ok(!Object.values(imported.schedule.channels).flat().some(row => row.id === 'TEST0000081'));
  await preview.tune('101');
  assert.match(play.screen, /OFF AIR/);
  assert.match(play.screen, /Watch Overtime Gold/);
  assert.equal(play.id, null);

  now = day + 6 * 3600000;
  await preview.tune('101');
  assert.equal(play.title, 'Updating today’s schedule…');
  assert.match(preview.guide(), /Updating today’s schedule/);
  check(Error('API key fixture rejected'));
  await new Promise(resolve => setImmediate(resolve));
  saved = JSON.parse(storage.get(key));
  assert.equal(saved.dailyBuilt, day);
  assert.match(preview.guide(), /upload check was incomplete/);
  assert.ok(saved.schedule.channels['101'].some(row => row.id === archive.id));
  assert.ok(saved.schedule.channels['103'].length);

  const reopened = makePreview(false);
  await reopened.init;
  assert.deepEqual(JSON.parse(storage.get(key)).schedule, saved.schedule);
  assert.doesNotMatch(reopened.guide(), /Updating today’s schedule/);
});
