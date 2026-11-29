const ResearchExport = (() => {
  const LIMIT = 100;
  const STORE = 'ultimate-tv-research-export';
  const idPattern = /^[A-Za-z0-9_-]{11}$/;
  const fields = ['title', 'description', 'publishedAt', 'duration', 'embeddable'];

  function creatorsFrom(master) {
    const creators = master.channels.flatMap(group => group.creators.map(({ handle, name }) => ({
      handle, name, channelNumber: group.channel.number
    })));
    if (creators.length !== 75 || new Set(creators.map(x => x.handle.toLowerCase())).size !== 75) {
      throw Error('The master roster must contain 75 distinct creators.');
    }
    return creators;
  }

  function newScan(creators) {
    return {
      schema: 'ultimate-tv-raw-research-v1',
      startedAt: new Date().toISOString(), completedAt: null, limitPerCreator: LIMIT,
      creators: creators.map(x => ({ ...x, status: 'pending' }))
    };
  }

  function video(raw) {
    const details = raw.contentDetails;
    const restriction = details?.regionRestriction;
    return {
      id: raw.id,
      title: raw.snippet?.title ?? null,
      description: raw.snippet?.description ?? null,
      publishedAt: raw.snippet?.publishedAt ?? null,
      duration: details?.duration ?? null,
      embeddable: typeof raw.status?.embeddable === 'boolean' ? raw.status.embeddable : null,
      regionRestriction: restriction ? Object.fromEntries(['allowed', 'blocked']
        .filter(name => Array.isArray(restriction[name])).map(name => [name, restriction[name]])) : null
    };
  }

  function failure(error, step) {
    const reason = error.reason || '';
    const temporary = !error.status || error.status === 401 || error.status === 429 || error.status >= 500 ||
      ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded', 'userRateLimitExceeded',
        'keyInvalid', 'ipRefererBlocked', 'accessNotConfigured', 'forbidden'].includes(reason);
    return {
      temporary,
      report: { step, httpStatus: Number.isInteger(error.status) ? error.status : null,
        message: temporary ? 'YouTube request interrupted or access unavailable. Resume after checking the connection or quota.'
          : 'YouTube rejected this creator’s request.' }
    };
  }

  async function collect(scan, { request, save, onProgress = () => {} }) {
    async function checkpoint() {
      try { await save(scan); }
      catch (error) {
        const checkpointError = Error('The research checkpoint could not be saved.');
        checkpointError.cause = error;
        checkpointError.storageFailure = true;
        throw checkpointError;
      }
    }
    for (const row of scan.creators) {
      if (row.status !== 'pending') continue;
      onProgress(row);
      let step = 'channel';
      try {
        if (!row.uploadsPlaylistId) {
          const response = await request('channels', { part: 'id,contentDetails', forHandle: row.handle });
          const channel = response.items?.[0];
          const uploads = channel?.contentDetails?.relatedPlaylists?.uploads;
          if (!channel?.id || !uploads) {
            row.status = 'failed';
            row.error = { step, message: 'Official channel or uploads playlist could not be found.' };
            await checkpoint();
            continue;
          }
          row.channelId = channel.id;
          row.uploadsPlaylistId = uploads;
          row.uploads = { ids: [], pages: 0, unreadableEntries: 0, duplicates: 0, nextPageToken: null, done: false };
          await checkpoint();
        }
        step = 'uploads';
        const uploads = row.uploads;
        while (!uploads.done) {
          const response = await request('playlistItems', {
            part: 'contentDetails', playlistId: row.uploadsPlaylistId, maxResults: 50,
            ...(uploads.nextPageToken ? { pageToken: uploads.nextPageToken } : {})
          });
          for (const item of response.items || []) {
            const id = item.contentDetails?.videoId;
            if (!idPattern.test(id || '')) uploads.unreadableEntries++;
            else if (uploads.ids.includes(id)) uploads.duplicates++;
            else uploads.ids.push(id);
          }
          uploads.pages++;
          uploads.nextPageToken = response.nextPageToken || null;
          uploads.done = uploads.pages === 2 || !uploads.nextPageToken;
          await checkpoint();
        }

        step = 'video metadata';
        row.videos ||= [];
        row.missingMetadata ||= [];
        row.metadataOffset ||= 0;
        while (row.metadataOffset < uploads.ids.length) {
          const batch = uploads.ids.slice(row.metadataOffset, row.metadataOffset + 50);
          const response = await request('videos', { part: 'snippet,contentDetails,status', id: batch.join(',') });
          const returned = new Map((response.items || []).map(raw => [raw.id, raw]));
          for (const id of batch) {
            const raw = returned.get(id);
            if (!raw) {
              row.missingMetadata.push({ id, reason: 'Video metadata not returned by YouTube.' });
              continue;
            }
            const item = video(raw);
            const missing = fields.filter(field => item[field] === null);
            if (missing.length) row.missingMetadata.push({ id, fields: missing });
            row.videos.push(item);
          }
          row.metadataOffset += batch.length;
          await checkpoint();
        }
        row.status = 'complete';
        row.collectedAt = new Date().toISOString();
        delete row.error;
        await checkpoint();
      } catch (error) {
        if (error.storageFailure) throw error;
        const { temporary, report } = failure(error, step);
        row.error = report;
        if (!temporary) row.status = 'failed';
        await checkpoint();
        if (temporary) return false;
      }
    }
    scan.completedAt = new Date().toISOString();
    await checkpoint();
    onProgress(null);
    return true;
  }

  function createExport(scan) {
    return {
      schema: scan.schema, startedAt: scan.startedAt, completedAt: scan.completedAt,
      limitPerCreator: scan.limitPerCreator,
      creators: scan.creators.map(row => ({
        handle: row.handle, name: row.name, channelNumber: row.channelNumber,
        channelId: row.channelId ?? null, uploadsPlaylistId: row.uploadsPlaylistId ?? null,
        status: row.status, collectedAt: row.collectedAt ?? null,
        listedVideoCount: row.uploads?.ids.length ?? 0,
        unreadablePlaylistEntries: row.uploads?.unreadableEntries ?? 0,
        duplicatePlaylistEntries: row.uploads?.duplicates ?? 0,
        error: row.error ?? null, missingMetadata: row.missingMetadata ?? [], videos: row.videos ?? []
      }))
    };
  }

  function connect({ request, connected }) {
    let scan;
    let running = false;
    let message = '';
    let database;
    function storage(value) {
      database ||= new Promise((resolve, reject) => {
        const open = indexedDB.open(STORE, 1);
        open.onupgradeneeded = () => open.result.createObjectStore('scan');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(Error('Research storage is unavailable.'));
        open.onblocked = () => reject(Error('Close other Ultimate TV tabs to open research storage.'));
      });
      return database.then(db => new Promise((resolve, reject) => {
        const tx = db.transaction('scan', value ? 'readwrite' : 'readonly');
        const store = tx.objectStore('scan');
        const operation = value ? store.put(value, 'current') : store.get('current');
        tx.oncomplete = () => resolve(operation.result);
        tx.onabort = () => reject(Error('The research checkpoint could not be saved.'));
      }));
    }

    let loaded;
    function load() {
      loaded ||= storage().then(saved => {
        scan = saved?.schema === 'ultimate-tv-raw-research-v1' ? saved : null;
      }).catch(error => { message = error.message; });
      return loaded;
    }

    function render() {
      const status = document.getElementById('research-export-status');
      if (!status) return;
      document.getElementById('research-export-start').disabled = running;
      const exportButton = document.getElementById('research-export-download');
      exportButton.hidden = !scan?.completedAt || Date.now() - Date.parse(scan.startedAt) >= 30 * 86400000;
      exportButton.disabled = running;
      const settled = scan?.creators.filter(row => row.status !== 'pending').length || 0;
      const failed = scan?.creators.filter(row => row.status === 'failed') || [];
      const failedList = failed.length ? ' Failed creators: ' + failed.map(row => '@' + row.handle).join(', ') + '.' : '';
      const missing = scan?.creators.reduce((n, row) => n + (row.missingMetadata?.length || 0) +
        (row.uploads?.unreadableEntries || 0), 0) || 0;
      status.textContent = scan ? `${settled}/75 creators checked · ${failed.length} failed · ${missing} incomplete metadata or playlist entries.${failedList}
        ${message || (scan.completedAt ? 'Ready to export.' : 'Select Collect Research Data to resume.')}` : message;
    }

    async function run() {
      if (!connected()) throw Error('Connect the YouTube API in Settings first.');
      const saved = await storage();
      if (saved?.schema === 'ultimate-tv-raw-research-v1') scan = saved;
      if (!scan || scan.completedAt || Date.now() - Date.parse(scan.startedAt) >= 30 * 86400000) {
        const response = await fetch('./master-programming.json');
        if (!response.ok) throw Error('The creator roster could not be loaded.');
        scan = newScan(creatorsFrom(await response.json()));
        await storage(scan);
      }
      const complete = await collect(scan, { request, save: storage, onProgress: row => {
        message = row ? 'Collecting @' + row.handle + '…' : 'Ready to export.';
        render();
      } });
      if (!complete) message = 'Collection paused. Check your connection or API quota, then press Collect Research Data again to resume.';
    }

    async function start() {
      if (running) return;
      running = true;
      render();
      try {
        await load();
        if (navigator.locks) {
          await navigator.locks.request(STORE, { ifAvailable: true }, async lock => {
            if (!lock) throw Error('Research is already running in another Ultimate TV tab.');
            await run();
          });
        } else await run();
      } catch (error) { message = error.message; }
      finally { running = false; render(); }
    }

    function download() {
      if (!scan?.completedAt || running || Date.now() - Date.parse(scan.startedAt) >= 30 * 86400000) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(createExport(scan), null, 2)], { type: 'application/json' }));
      const anchor = Object.assign(document.createElement('a'), {
        href: url, download: 'Ultimate-TV-Research-' + scan.completedAt.slice(0, 10) + '.json'
      });
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    document.addEventListener('click', event => {
      if (event.target.closest('#research-export-start')) start();
      if (event.target.closest('#research-export-download')) download();
    });
    return { render: () => { render(); load().then(render); } };
  }

  return { connect, creatorsFrom, newScan, collect, createExport };
})();
if (typeof module !== 'undefined') module.exports = ResearchExport;
