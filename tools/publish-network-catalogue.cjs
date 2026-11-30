const fs = require('node:fs');
const { eligible, compile, duration } = require('../approved-network.js');
const network = compile(require('../programme-register.json'));

async function main() {
  const [, , approvalsPath, cataloguePath] = process.argv;
  const key = process.env.UTV_YOUTUBE_API_KEY;
  if (!key || !approvalsPath || !cataloguePath) {
    throw Error('Set UTV_YOUTUBE_API_KEY and supply approvals JSON and catalogue JSON paths.');
  }
  const approvals = JSON.parse(fs.readFileSync(approvalsPath));
  const catalogue = JSON.parse(fs.readFileSync(cataloguePath));
  const old = new Map(catalogue.videos.filter(row => row.reviewed).map(row => [row.id, row]));
  const checkedAt = new Date().toISOString();
  const videos = [];
  const unavailable = [];
  const known = new Set();
  for (const row of approvals.videos) {
    const creator = network.creators.get(row.handle);
    if (!creator || !/^[\w-]{11}$/.test(row.id) || known.has(row.id) ||
        !row.suitable || row.short !== false || !row.identity || !row.matches?.length ||
        !row.matches.every(id => {
          const def = network.definitions.get(id);
          return def && (!def.handle || def.handle === row.handle) &&
            (!def.sources?.length || def.sources.some(source => source.toLowerCase() === row.handle));
        })) throw Error('Invalid editorial approval for ' + row.id);
    known.add(row.id);
  }
  for (let i = 0; i < approvals.videos.length; i += 50) {
    const batch = approvals.videos.slice(i, i + 50);
    const query = new URLSearchParams({ part: 'snippet,status,contentDetails', id: batch.map(v => v.id).join(',') });
    const response = await fetch('https://www.googleapis.com/youtube/v3/videos?' + query, {
      headers: { 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) throw Error('YouTube metadata request failed with HTTP ' + response.status);
    const remote = new Map((await response.json()).items.map(v => [v.id, v]));
    for (const approval of batch) {
      const { id, handle, identity, matches, kind, sequence, publicDescription, originalEventAt, originalBroadcastAt } = approval;
      const api = remote.get(id);
      const { contentDetails: details, snippet, status } = api || {};
      const restriction = details?.regionRestriction;
      const row = {
        id, handle, identity, matches, kind, sequence, publicDescription, originalEventAt, originalBroadcastAt,
        channelId: snippet?.channelId, publishedAt: snippet?.publishedAt, duration: duration(details?.duration),
        public: status?.privacyStatus === 'public' && status.uploadStatus === 'processed',
        embeddable: status?.embeddable === true,
        uk: !restriction?.blocked?.includes('GB') && (!restriction?.allowed || restriction.allowed.includes('GB')),
        ageAppropriate: Boolean(details && details.contentRating?.ytRating !== 'ytAgeRestricted'),
        reviewed: true, approvedAt: old.get(id)?.approvedAt || checkedAt,
        checkedAt: old.get(id)?.checkedAt || checkedAt, verifiedAt: checkedAt,
        marathonApproved: approval.marathonApproved === true
      };
      if (row.channelId !== network.creators.get(handle).channelId || snippet?.liveBroadcastContent !== 'none' ||
          !eligible({ ...row, checkedAt }, Date.parse(checkedAt) + 1, false)) unavailable.push(id);
      else videos.push(row);
    }
  }
  const activeOccurrences = approvals.activeOccurrences || [];
  for (const item of activeOccurrences) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.broadcastDate) || !network.definitions.has(item.id)) {
      throw Error('Invalid activation for ' + item.id);
    }
  }
  const releases = { ...catalogue, release: checkedAt, activeOccurrences, videos };
  fs.writeFileSync(cataloguePath + '.tmp', JSON.stringify(releases) + '\n');
  fs.renameSync(cataloguePath + '.tmp', cataloguePath);
  console.log(JSON.stringify({ published: videos.length, unavailable }, null, 2));
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
