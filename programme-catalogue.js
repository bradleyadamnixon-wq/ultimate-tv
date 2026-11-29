/* Metadata and editorial decisions have different lifetimes. A refresh never
 * grants approval, and removed videos lose their current playback eligibility. */
const ProgrammeCatalogue = (() => {
  const DAY = 86400000;
  const kinds = ['full', 'standalone', 'documentary', 'archive', 'highlight', 'analysis', 'clip',
    'recording', 'premiere', 'upcoming', 'live', 'unavailable'];
  const limits = { daily: 400, freshness: 30 * DAY };
  const chunks = ids => Array.from({ length: Math.ceil(ids.length / 50) },
    (_, i) => ids.slice(i * 50, (i + 1) * 50));
  const unique = ids => [...new Set(ids)];
  const quotaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

  function metadata(video, handle, channelId, checked, duration) {
    const { snippet, status, contentDetails, liveStreamingDetails } = video;
    if (!snippet || !status || !contentDetails || snippet.channelId !== channelId) return null;
    const { regionRestriction, contentRating } = contentDetails;
    const time = value => Date.parse(value) || 0;
    return {
      id: video.id, handle, channelId, title: snippet.title,
      published: snippet.publishedAt, checked,
      duration: duration(contentDetails.duration),
      public: status.privacyStatus === 'public',
      embeddable: status.embeddable === true,
      ageRestricted: contentRating?.ytRating === 'ytAgeRestricted',
      gb: !regionRestriction?.blocked?.includes('GB') &&
        (!regionRestriction?.allowed || regionRestriction.allowed.includes('GB')),
      state: snippet.liveBroadcastContent,
      actualStart: time(liveStreamingDetails?.actualStartTime),
      actualEnd: time(liveStreamingDetails?.actualEndTime),
      scheduled: time(liveStreamingDetails?.scheduledStartTime)
    };
  }

  function suggested(row) {
    if (!row.public || !row.gb || !row.embeddable || row.ageRestricted) return 'unavailable';
    if (row.state === 'upcoming' || row.state === 'live') return 'upcoming';
    if (row.actualEnd) return 'recording';
    return row.duration < 240 ? 'clip' : 'standalone';
  }

  function connect(state, persist, request, duration, isConnected) {
    let busy = false;
    const { videos, review, sources, playlists } = state;
    function get(id) {
      const row = videos[id];
      return row ? { ...row, kind: suggested(row), ...review[id] } : null;
    }
    function list() { return Object.keys(videos).map(get); }
    function importCached(rows, handles) {
      let added = 0;
      for (const row of rows) {
        const { id, handle, channelId, title, duration, published, checked } = row;
        if (Object.hasOwn(videos, id) || row.source !== 'api' || row.embeddable !== true ||
            !UTV.valid(id) || !handles.has(UTV.H(handle)) || !/^UC[\w-]{22}$/.test(channelId || '') ||
            row.state !== 'none' || !Number.isFinite(checked) || checked > Date.now() ||
            Date.now() - checked >= limits.freshness || !Number.isFinite(Date.parse(published)) ||
            !Number.isFinite(duration) || duration <= 0) continue;
        videos[id] = { id, handle, channelId, title, duration, published, checked,
          state: 'none', public: true, embeddable: true, gb: true, ageRestricted: false };
        added++;
      }
      if (added) persist();
      return added;
    }
    async function api(resource, params) {
      if (!isConnected()) throw Error('Connect the YouTube API in Settings.');
      const date = quotaDay.format(Date.now());
      if (state.quota.date !== date) state.quota = { date, used: 0 };
      if (state.quota.used >= limits.daily) throw Error('Daily catalogue quota budget reached.');
      state.quota.used++;
      persist();
      return request(resource, params);
    }
    async function verifiedSource(handle) {
      const old = sources[handle];
      if (old && Date.now() - old.checked < 29 * DAY) return old;
      const response = await api('channels', { forHandle: handle, part: 'id,contentDetails' });
      const channel = response.items?.[0];
      if (!channel?.contentDetails?.relatedPlaylists?.uploads) throw Error('Cannot resolve @' + handle);
      return sources[handle] = { id: channel.id, uploads: channel.contentDetails.relatedPlaylists.uploads,
        checked: Date.now(), scanned: old?.scanned };
    }
    async function refresh(ids, owners) {
      for (const batch of chunks(unique(ids).filter(UTV.valid))) {
        const response = await api('videos', { id: batch.join(','), part: 'snippet,status,contentDetails,liveStreamingDetails' });
        const current = new Map((response.items || []).map(v => [v.id, v]));
        for (const id of batch) {
          const old = videos[id];
          const owner = owners[id] || old;
          const raw = current.get(id);
          const row = raw && owner && metadata(raw, owner.handle, owner.channelId, Date.now(), duration);
          if (row) videos[id] = row;
          else if (old) videos[id] = { ...old, public: false, checked: Date.now() };
        }
        persist();
      }
    }
    async function run(callback) {
      if (busy) throw Error('A catalogue request is already running.');
      busy = true;
      try { return await callback(); }
      finally { busy = false; }
    }
    function scan(handle, forced = false, publishedSince = null) {
      return run(async () => {
        const channel = await verifiedSource(handle);
        if (!forced && Date.now() - (channel.scanned || 0) < DAY) return;
        let pageToken;
        let pages = 0;
        do {
          const response = await api('playlistItems', {
            playlistId: channel.uploads, part: 'contentDetails',
            maxResults: publishedSince === null ? 25 : 50, ...(pageToken ? { pageToken } : {})
          });
          const dates = (response.items || []).map(item => Date.parse(item.contentDetails.videoPublishedAt));
          const ids = (response.items || []).filter((item, i) => publishedSince === null ||
            !Number.isFinite(dates[i]) || dates[i] >= publishedSince)
            .map(item => item.contentDetails.videoId)
            .filter(id => !videos[id] || Date.now() - videos[id].checked >= 7 * DAY);
          await refresh(ids, Object.fromEntries(ids.map(id => [id, { handle, channelId: channel.id }])));
          pageToken = response.nextPageToken;
          pages++;
          if (publishedSince === null || dates.some(date => date < publishedSince)) break;
          if (pages >= 4 && pageToken) throw Error('Could not finish checking yesterday’s uploads for @' + handle);
        } while (pageToken);
        channel.scanned = Date.now();
        persist();
      });
    }
    function discover(handle) {
      return run(async () => {
        const channel = await verifiedSource(handle);
        const cacheKey = 'channel:' + handle;
        if (playlists[cacheKey]?.checked > Date.now() - DAY) return playlists[cacheKey].items;
        const response = await api('playlists', { channelId: channel.id, part: 'snippet,contentDetails,status', maxResults: 50 });
        const items = (response.items || []).filter(row => row.status?.privacyStatus === 'public')
          .map(row => ({ id: row.id, title: row.snippet.title, count: row.contentDetails.itemCount }));
        playlists[cacheKey] = { checked: Date.now(), items };
        persist();
        return items;
      });
    }
    function readPlaylist(handle, playlistId) {
      return run(async () => {
        if (!/^[\w-]{10,100}$/.test(playlistId)) throw Error('Enter a YouTube playlist ID.');
        const channel = await verifiedSource(handle);
        const cached = playlists[playlistId];
        if (cached?.handle === handle && cached.checked > Date.now() - DAY && !cached.next) return cached;
        const result = cached?.handle === handle && cached.next ? cached :
          { handle, checked: 0, title: '', items: [], next: null };
        if (!result.title) {
          const response = await api('playlists', { id: playlistId, part: 'snippet,status' });
          const info = response.items?.[0];
          if (info?.status?.privacyStatus !== 'public' || info.snippet.channelId !== channel.id) {
            throw Error('Choose a public playlist owned by this creator.');
          }
          result.title = info.snippet.title;
        }
        const response = await api('playlistItems', { playlistId, part: 'snippet,contentDetails',
          maxResults: 50, ...(result.next ? { pageToken: result.next } : {}) });
        const positions = (response.items || []).map(item => ({ id: item.contentDetails.videoId,
          position: item.snippet.position })).filter(item => UTV.valid(item.id));
        const ids = positions.map(item => item.id).filter(id => !videos[id] || Date.now() - videos[id].checked >= DAY);
        await refresh(ids, Object.fromEntries(ids.map(id => [id, { handle, channelId: channel.id }])));
        result.items.push(...positions);
        result.items.sort((a, b) => a.position - b.position);
        result.next = response.nextPageToken || null;
        result.checked = Date.now();
        playlists[playlistId] = result;
        persist();
        return result;
      });
    }
    function addVideo(handle, id) {
      return run(async () => {
        if (!UTV.valid(id)) throw Error('Enter an 11-character YouTube video ID.');
        const channel = await verifiedSource(handle);
        await refresh([id], { [id]: { handle, channelId: channel.id } });
        if (!videos[id] || videos[id].channelId !== channel.id) {
          throw Error('YouTube did not return this video from the selected creator.');
        }
      });
    }
    function refreshReviewed(liveOnly = false) {
      const interval = liveOnly ? 2 * 60000 : 7 * DAY;
      const ids = list().filter(v => v.approved &&
        (!liveOnly || ['live', 'upcoming', 'premiere'].includes(v.kind) && !v.actualEnd) &&
        Date.now() - v.checked >= interval).map(v => v.id);
      return ids.length && !busy ? run(() => refresh(ids, {})) : Promise.resolve();
    }
    return { get, list, importCached, scan, discover, readPlaylist, addVideo, refreshReviewed,
      busy: () => busy, estimate: handles => 3 * handles.length,
      limits, quotaDay };
  }
  return { kinds, connect };
})();
