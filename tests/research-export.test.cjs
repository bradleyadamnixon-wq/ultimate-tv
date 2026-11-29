const assert = require('node:assert/strict');
const { test } = require('node:test');
const { creatorsFrom, newScan, collect, createExport } = require('../research-export.js');
const roster = creatorsFrom(require('../master-programming.json'));
const id = index => 'VID' + String(index).padStart(8, '0');
const uploadsPage = start => Array.from({ length: 50 }, (_, index) => ({
  contentDetails: { videoId: id(start + index) }
}));

test('registers exactly the 75 creators and resumes at the next pending batch', async () => {
  assert.equal(roster.length, 75);
  const scan = newScan(roster.slice(0, 3));
  const calls = [];
  let saved;
  let failOnce = true;
  const request = async (resource, params) => {
    calls.push([resource, params]);
    if (resource === 'channels') {
      if (params.forHandle === roster[1].handle) return { items: [] };
      return { items: [{ id: 'UCsample', contentDetails: { relatedPlaylists: { uploads: 'UUsample' } } }] };
    }
    if (resource === 'playlistItems') {
      return { items: uploadsPage(params.pageToken ? 50 : 0), nextPageToken: params.pageToken ? 'older' : 'second' };
    }
    const ids = params.id.split(',');
    if (ids[0] === id(50) && failOnce) {
      failOnce = false;
      throw Object.assign(Error('secret-in-provider-error'), { status: 403, reason: 'quotaExceeded' });
    }
    return { items: ids.filter(videoId => videoId !== id(99)).reverse().map(videoId => ({
      id: videoId, snippet: { title: 'Raw title', description: '', publishedAt: '2026-11-28T19:00:03Z' },
      contentDetails: { duration: 'PT2M', regionRestriction: { blocked: ['GB'] } },
      status: { embeddable: false }, secret: 'secret-in-provider-response'
    })) };
  };
  const save = value => { saved = structuredClone(value); };
  assert.equal(await collect(scan, { request, save }), false);
  assert.equal(saved.creators[0].metadataOffset, 50);
  assert.equal(saved.completedAt, null);
  calls.length = 0;
  const resumed = structuredClone(saved);
  assert.equal(await collect(resumed, { request, save }), true);
  assert.equal(calls[0][0], 'videos');
  assert.equal(calls[0][1].id.split(',')[0], id(50));
  assert.equal(calls.filter(([resource]) => resource === 'playlistItems').length, 2);
  const result = createExport(resumed);
  assert.equal(result.creators[0].listedVideoCount, 100);
  assert.equal(result.creators[0].videos.length, 99);
  assert.equal(result.creators[0].videos[0].id, id(0));
  assert.equal(result.creators[0].videos[0].description, '');
  assert.equal(result.creators[0].videos[0].embeddable, false);
  assert.deepEqual(result.creators[0].videos[0].regionRestriction, { blocked: ['GB'] });
  assert.deepEqual(result.creators[0].missingMetadata, [{ id: id(99), reason: 'Video metadata not returned by YouTube.' }]);
  assert.equal(result.creators[1].status, 'failed');
  assert.equal(result.creators[2].status, 'complete');
  assert.ok(result.completedAt);
  assert.doesNotMatch(JSON.stringify({ saved, result }), /secret-in-provider/);
  assert.doesNotMatch(JSON.stringify(result), /nextPageToken|metadataOffset/);
});

test('does not hide missing fields or turn a checkpoint write failure into an API error', async () => {
  const scan = newScan(roster.slice(0, 1));
  const request = async resource => ({
    items: resource === 'channels'
      ? [{ id: 'UCsample', contentDetails: { relatedPlaylists: { uploads: 'UUsample' } } }]
      : resource === 'playlistItems' ? [{ contentDetails: { videoId: id(0) } }] : [{ id: id(0) }]
  });
  await collect(scan, { request, save: () => {} });
  const row = createExport(scan).creators[0];
  assert.deepEqual(row.missingMetadata[0].fields, ['title', 'description', 'publishedAt', 'duration', 'embeddable']);
  assert.equal(row.videos[0].regionRestriction, null);
  await assert.rejects(collect(newScan(roster.slice(0, 1)), { request, save: () => { throw Error('disk full'); } }),
    /checkpoint could not be saved/);
});
