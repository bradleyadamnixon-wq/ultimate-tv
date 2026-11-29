const Broadcast = (() => {
  const DAY = 86400000;
  const SCHEDULE_REVISION = 'approved-network-v018-2';
  let network, networkData, byVideo;
  const STORE = 'ultimate-tv-broadcast-v2';
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'short' });
  const labels = { programme: 'Programme', marathon: 'Marathon', full: 'Full episode', standalone: 'Standalone', documentary: 'Documentary',
    archive: 'Archive', highlight: 'Highlights', analysis: 'Post-match analysis', clip: 'Short clip', recording: 'Livestream recording',
    premiere: 'Premiere', upcoming: 'Upcoming event', live: 'Confirmed live', unavailable: 'Unavailable',
    off_air: 'Off Air', repeat: 'Library repeat', filler: 'Filler', intermission: 'Intermission' };
  const defaults = { videos: {}, review: {}, sources: {}, playlists: {}, quota: {}, series: [],
    config: null, schedule: null, ledger: [], aired: {}, reminders: [] };
  let state;
  try { state = { ...defaults, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; }
  catch { state = structuredClone(defaults); }

  let master, catalogue, app, error = '', channel = '101', day = 0;
  let lastNow = 0, lastDiscovery = 0, tuneTimer, joined = false;
  const byNumber = n => master.channels.find(c => c.channel.number === n);
  const room = c => c.channel.number;
  const e = value => app.escape(value);
  const option = (value, label, selected) => `<option value="${e(value)}"${value === selected ? ' selected' : ''}>${e(label)}</option>`;
  const button = (action, label, id = '') => `<button data-broadcast="${action}" data-value="${e(id)}">${e(label)}</button>`;
  const stationMarks = {
    '101': ['OVERTIME', 'SPORTS 1'],
    '102': ['OVERTIME', 'SPORTS 2'],
    '103': ['OVERTIME', 'GOLD'],
    '201': ['DETOUR', 'TV'],
    '301': ['SAVE', 'POINT'],
    '401': ['THE CHAOS', 'ROOM'],
    '501': ['TIME', 'MACHINE']
  };
  const channelLogo = number => {
    const [top, bottom] = stationMarks[number];
    return `<span class="channel-logo channel-logo-${number}" aria-hidden="true">
      <span>${top}</span><strong>${bottom}</strong></span>`;
  };
  const guideChannels = selected => master.channels.map(c => option(room(c), c.channel.number + ' · ' + c.channel.name, selected)).join('');
  const path = id => 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
  const entry = id => byVideo?.get(id) || state.localClearance?.[id] || catalogue?.get(id);

  function persist() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); }
    catch { app.notice('Broadcast storage is full or unavailable. Recent changes may be lost on reload.'); }
  }

  function schedule(rebuild = false, t = Date.now()) {
    const today = UTV.civil(t);
    const saved = state.approvedSchedule;
    const version = SCHEDULE_REVISION + ':' + (networkData.release || networkData.sourceCompletedAt) + ':' + (state.reviewRevision || 0);
    if (!rebuild && saved?.day === today && saved.version === version) return saved;
    const visibleFrom = today - DAY;
    const firstDay = Math.min(visibleFrom, ApprovedNetwork.EPOCH);
    const cleared = [...networkData.videos, ...Object.values(state.localClearance || {}).filter(v => !byVideo.has(v.id))]
      .filter(v => v.reviewed === true);
    const startDay = cleared.length ? firstDay : visibleFrom;
    const plan = ApprovedNetwork.plan(network, cleared, { firstDay: startDay, visibleFrom,
      days: Math.round((today + 7 * DAY - startDay) / DAY) });
    const history = new Map((state.approvedHistory || []).map(row => [row.channel + ':' + row.start, row]));
    for (const row of [...(saved?.ledger || []), ...plan.ledger]) {
      if (row.end <= t && row.end >= t - 30 * DAY) history.set(row.channel + ':' + row.start, row);
    }
    state.approvedHistory = [...history.values()].filter(row => row.end >= t - 30 * DAY);
    state.approvedSchedule = { ...plan, ledger: plan.ledger.filter(row => row.end >= t - 30 * DAY), day: today, version };
    persist();
    return state.approvedSchedule;
  }

  function current(number, t) {
    return UTV.current(schedule(false, t), number, t);
  }

  function render() {
    return master ? guide() : '<p role="status">' + (error ? e(error) : 'Loading TV Guide…') + '</p>';
  }

  function change(event) {
    if (!master) return;
    const { dataset, value } = event.target;
    if (dataset.field === 'tuner') return tune(value);
    if (dataset.field === 'channel') channel = value;
    else if (dataset.field === 'day') day = Number(value);
    else return;
    app.render();
  }

  function click(event) {
    const control = event.target.closest('[data-broadcast]');
    if (!control || !master) return;
    const { broadcast: task, value: id } = control.dataset;
    if (task === 'openReview') {
      app.go('Settings');
      document.getElementById('network-review')?.scrollIntoView();
      return;
    }
    if (task === 'scanReview') return scanReview();
    if (task === 'approveReview') return approveReview(control, id);
    if (task === 'skipReview') {
      state.skippedIntake = { ...state.skippedIntake, [id]: Date.now() };
      refreshReview();
      persist();
      return;
    }
    if (task === 'exportIntake') return exportIntake();
    if (task === 'tune' || task === 'restart') return tune(id, task === 'restart');
    if (task === 'adjacent') {
      const numbers = master.channels.map(room);
      return tune(numbers[(numbers.indexOf(channel) + Number(id) + numbers.length) % numbers.length]);
    }
    if (task === 'ondemand' && UTV.eligible(catalogue.get(id), Date.now())) {
      const row = catalogue.get(id);
      return app.play({ id, title: row.title, description: labels[row.kind], offset: app.history()[id]?.time || 0 });
    }
    if (task !== 'remind') return;
    const [n, start] = id.split(':');
    const row = schedule().channels[n]?.find(p => p.start === Number(start));
    if (!row?.id || row.start <= Date.now()) return;
    const hasReminder = state.reminders.some(r => r.n === n && r.start === row.start);
    state.reminders = state.reminders.filter(r => r.n !== n || r.start !== row.start);
    if (!hasReminder) state.reminders.push({ n, start: row.start, id: row.id, title: row.title });
    persist();
    app.render();
  }

  function tickerItem(number, position, t, upcoming) {
    if (position === 0) return { label: 'Up next', title: upcoming?.title || 'See TV Guide' };
    const other = master.channels.filter(c => room(c) !== number)[position - 1];
    const on = current(room(other), t);
    return {
      label: 'Now · ' + room(other),
      title: on?.kind === 'ident' ? 'Station ident' : on?.title || 'Intermission'
    };
  }

  function tune(number, restart = false) {
    if (!byNumber(number)) return;
    channel = number;
    if (state.lastTuned !== number) {
      state.lastTuned = number;
      persist();
    }
    const now = Date.now();
    const p = current(number, now);
    const row = p?.id && entry(p.id);
    const available = row?.reviewed === true;
    joined = true;
    const controls = `<div class="tvremote">${channelLogo(number)}<label>Channel <select data-field="tuner">${guideChannels(number)}</select></label>
      ${button('adjacent', '‹ CH −', '-1')} ${button('adjacent', 'CH + ›', '1')}
      ${available && p.kind !== 'live' ? button('restart', 'Start over', number) : ''}
      <button data-act="broadcastfull">⛶ Full screen</button></div>`;
    const closedown = p?.kind === 'off_air';
    const ident = p?.kind === 'ident' || p?.kind === 'intermission';
    const upcoming = p && (p.upcoming || schedule(false, now).channels[number]
      .find(row => row.id && row.start >= p.end));
    const firstTicker = tickerItem(number, 0, now, upcoming);
    let tickerPosition = 0, nextTickerAt = now + 8000;
    const branding = `<div class="player-station-brand">
      <time class="station-clock" aria-label="UK time">${time.format(now)}</time>
      <button class="secondary station-controls-toggle" data-act="broadcastcontrols" aria-expanded="false">Controls</button>
      <div class="station-ticker"><b>${e(firstTicker.label)}</b><span class="station-ticker-window">
        <span>${e(firstTicker.title)}</span></span></div>
      ${channelLogo(number)}
    </div>`;
    const screen = ident ? `<div class="station-ident">
      <span class="station-ident-logo">${channelLogo(number)}</span>
      ${p?.kind === 'intermission' ? '<p>Intermission</p>' : ''}
      ${upcoming ? `<p><b>Up next</b> ${e(upcoming.title)} · ${time.format(upcoming.start)} UK</p>` : ''}</div>`
      : closedown ? `<div class="overtime-closedown"><span>${e(byNumber(number).channel.name.toUpperCase())}</span>
      <strong>OFF AIR</strong><p>Back at ${p ? time.format(p.end) : ''} UK time</p>${number === '103' ? '' : button('tune', 'Watch Overtime Gold', '103')}</div>`
      : '';
    const description = closedown || ident ? '' : available ? [labels[p.kind], p.description].filter(Boolean).map(e).join(' · ') :
      'Intermission · ' + e(p?.block || byNumber(number).channel.name);
    app.play({
      controls, screen, branding, title: available || screen ? p.title : 'Intermission', description,
      id: available ? p.id : null, offset: restart || !p || p.kind === 'live' ? 0 : (now - p.start) / 1000,
      live: p?.kind === 'live', fallback: available || screen ? '' : p?.id ?
        'This programme is temporarily unavailable.' : 'No playable programme fits this slot.'
    });
    clearInterval(tuneTimer);
    const key = JSON.stringify([p?.id, p?.start, p?.kind, Boolean(available)]);
    tuneTimer = setInterval(() => {
      if (!document.getElementById('broadcast-player')) {
        clearInterval(tuneTimer);
        return;
      }
      const t = Date.now(), next = current(number, t);
      const panel = document.getElementById('broadcast-player');
      const clock = panel.querySelector('.station-clock');
      const minute = time.format(t);
      if (clock && clock.textContent !== minute) clock.textContent = minute;
      const ticker = panel.querySelector('.station-ticker');
      if (ticker && t >= nextTickerAt) {
        tickerPosition = (tickerPosition + 1) % master.channels.length;
        nextTickerAt = t + 8000;
        const item = tickerItem(number, tickerPosition, t, upcoming);
        ticker.querySelector('b').textContent = item.label;
        const title = ticker.querySelector('.station-ticker-window > span');
        title.textContent = item.title;
        title.title = item.title;
      }
      const eligible = Boolean(next?.id && entry(next.id)?.reviewed);
      if (JSON.stringify([next?.id, next?.start, next?.kind, eligible]) !== key) tune(number);

    }, 1000);
  }

  function guide() {
    const now = Date.now();
    const p = schedule();
    const civil = UTV.civil(now) + day * DAY;
    const start = UTV.at(civil, 0), end = UTV.at(civil + DAY, 0);
    const lines = master.channels.map(c => {
      const n = room(c);
      const on = current(n, now);
      const upcoming = p.channels[n].find(row => row.start > now && row.id);
      const progress = on && Number.isFinite(on.end) ?
        `<progress max="${on.end - on.start}" value="${now - on.start}" aria-label="Current programme progress"></progress>` : '';
      return `<article class="panel"><h2 class="broadcast-station" aria-label="${e(n + ' · ' + c.channel.name)}">
        ${channelLogo(n)}<span class="broadcast-station-number" aria-hidden="true">${e(n)}</span></h2>
        <div class="broadcast-on-now"><p><b>On Now</b> ${e(on?.title || 'Intermission')}
        ${on?.kind === 'live' ? ' · Confirmed live' : ''}</p>${progress}</div>
        <p><b>Up Next</b> ${e(on?.kind === 'off_air' ? 'Back at ' + time.format(on.end) + ' UK time' : upcoming?.title || 'Intermission')}</p>
        ${button('tune', 'Tune in', n)}</article>`;
    });
    const hasProgrammes = Object.values(p.channels).some(rows => rows.some(row => row.id && row.end > now));
    const setup = !hasProgrammes ? `<section class="panel"><h2>Fill your TV Guide</h2>
      <p>Scan your registered creators, then review videos to add them to this guide.</p>
      <div class="toolbar">${button('openReview', 'Review programmes')}</div></section>` : '';
    const rows = p.channels[channel].filter(row => row.kind !== 'ident' && row.end > start && row.start < end);
    const timetable = rows.map(row => `<li><time>${time.format(row.start)}–${time.format(row.end)}</time>
      <strong>${e(row.title)}</strong>
      ${row.id ? ' · ' + e([labels[row.kind], row.delaySeconds >= 60 ? 'Delayed ' + Math.floor(row.delaySeconds / 60) + ' min' : ''].filter(Boolean).join(' · ')) : ''}
      ${row.id && row.description ? '<p>' + e(row.description) + '</p>' : ''}
      ${row.id && row.start > now ? button('remind', state.reminders.some(r => r.n === channel && r.start === row.start) ?
        'Remove reminder' : 'Remind me', channel + ':' + row.start) : ''}</li>`).join('');
    return `<h1>TV Guide</h1>${setup}<div class="broadcast-grid broadcast-channel-list">${lines.join('')}</div>
      <h2>Seven-day guide</h2><div class="toolbar"><select aria-label="Channel" data-field="channel">${guideChannels(channel)}</select>
      <select aria-label="Day" data-field="day">${Array.from({ length: 7 }, (_, i) =>
        option(String(i), date.format(UTV.at(UTV.civil(now) + i * DAY, 0)), String(day))).join('')}</select>
      <span>UK time</span></div>
      <ol class="broadcast-guide">${timetable || '<li>No remaining slots for this day.</li>'}</ol>`;
  }

  function tick() {
    if (!master) return;
    const t = Date.now();
    const plan = schedule(false, t);
    const history = new Map((state.approvedHistory || []).map(row => [row.channel + ':' + row.start, row]));
    const previousCount = history.size;
    for (const row of plan.ledger) {
      if (row.end <= t && row.end >= t - 30 * DAY) history.set(row.channel + ':' + row.start, row);
    }
    if (history.size !== previousCount) {
      state.approvedHistory = [...history.values()];
      persist();
    }

    const due = state.reminders.filter(r => r.start <= t);
    if (due.length) {
      state.reminders = state.reminders.filter(r => r.start > t);
      persist();
      const text = due.filter(r => t - r.start < 15 * 60000 && byNumber(r.n) && current(r.n, t)?.id === r.id)
        .map(r => 'Now starting on ' + byNumber(r.n).channel.name + ' · ' + r.title).join(' / ');
      if (text) app.notice(text);
    }
    if (t - lastNow >= 60000 && !document.hidden) {
      lastNow = t;
      if (app.page() === 'TV Guide' && !joined) app.render();
      if (app.connected() && app.autoDiscover()) discoverIncremental(t).catch(() => {});
    }
    if (!document.getElementById('broadcast-player')) joined = false;
  }

  let refreshing = false, reviewMessage = '';

  function suggestions(row) {
    return (row.matches || []).map(id => network.definitions.get(id)).filter(def =>
      def && def.id !== 'jet-lag-main' &&
      !/archive_slot|sequential_archive|fixed_archive|live|special|seasonal|marathon/.test(def.mode || '') &&
      !/marathon/.test(def.id) && row.kind !== 'marathon' &&
      (def.id !== 'tna-sunday' || row.duration <= 10800 &&
        ['highlight', 'episode', 'analysis', 'feature'].includes(row.kind)));
  }

  function reviewable(row) {
    if (!row) return false;
    return ApprovedNetwork.eligible({ ...row, reviewed: true, approvedAt: row.checkedAt }, Date.now() + 1, false);
  }

  function reviewPanel() {
    if (!network) return '<section class="panel" id="network-review"><h2>Programme Review</h2><p>Loading the programme register…</p></section>';
    const queue = Object.values(state.approvedIntake || {}).filter(row => reviewable(row) &&
      !state.skippedIntake?.[row.id] && !state.localClearance?.[row.id] && !byVideo.has(row.id) && suggestions(row).length);
    return `<section class="panel" id="network-review"><h2>Programme Review</h2>
      <p>Review suggested matches against the programme register. Approvals apply to this browser from the next UK broadcast day.</p>
      ${app.connected() ? `<button data-broadcast="scanReview" ${refreshing ? 'disabled' : ''}>Find programmes</button>` :
        '<p>Save your YouTube API key below to find programmes.</p>'}
      <p role="status">${e(reviewMessage || queue.length + ' candidates to review')}</p>
      ${queue.slice(0, 12).map(row => `<article class="panel">
        <h3>${e(row.title)}</h3>
        <p>@${e(row.handle)} · ${Math.ceil(row.duration / 60)} min · ${e(date.format(Date.parse(row.publishedAt)))} UK</p>
        <p><a href="${path(row.id)}" target="_blank" rel="noopener">Watch on YouTube ↗</a></p>
        <label>Programme <select data-review-programme>${suggestions(row).map(def =>
          option(def.id, def.name, '')).join('')}</select></label>
        <p><label><input type="checkbox" data-review-confirm> I checked the video, its suitability and programme match.</label></p>
        <div class="toolbar">${button('approveReview', 'Approve', row.id)} ${button('skipReview', 'Skip', row.id)}</div>
      </article>`).join('')}
    </section>`;
  }

  function refreshReview() {
    const panel = document.getElementById('network-review');
    if (panel) panel.outerHTML = reviewPanel();
  }

  function approveReview(control, id) {
    const row = state.approvedIntake?.[id];
    const card = control.closest('article');
    const match = card.querySelector('[data-review-programme]').value;
    if (!row || !reviewable(row) || !suggestions(row).some(def => def.id === match)) return;
    if (!card.querySelector('[data-review-confirm]').checked) {
      return app.notice('Confirm that you checked the video before approving it.');
    }
    state.localClearance = { ...state.localClearance, [id]: { ...row, matches: [match],
      reviewed: true, approvedAt: new Date().toISOString() } };
    state.reviewRevision = (state.reviewRevision || 0) + 1;
    persist();
    reviewMessage = 'Approved for this device. The guide can use it from the next UK broadcast day.';
    refreshReview();
  }

  async function scanReview() {
    if (refreshing || !app.connected()) return;
    refreshing = true;
    const sources = [...network.creators.entries()];
    let failed = 0;
    try {
      for (let index = 0; index < sources.length; index += 3) {
        reviewMessage = `Checking creators ${index + 1}–${Math.min(index + 3, sources.length)} of ${sources.length}…`;
        const status = document.querySelector('#network-review [role="status"]');
        if (status) status.textContent = reviewMessage;
        const scanButton = document.querySelector('[data-broadcast="scanReview"]');
        if (scanButton) scanButton.disabled = true;
        failed += await collectCandidates(sources.slice(index, index + 3), Date.now(), true);
      }
      reviewMessage = failed ? `Scan finished. ${failed} creator playlists could not be checked.` : 'Scan finished.';
    } catch (err) {
      reviewMessage = err.reason === 'quotaExceeded' ? 'YouTube API quota reached. Try again after it resets.' :
        'The scan stopped because YouTube could not complete a request. Check the API connection and try again.';
    } finally {
      refreshing = false;
      refreshReview();
    }
  }

  async function discoverIncremental(t) {
    if (refreshing || t - lastDiscovery < 15 * 60000) return;
    lastDiscovery = t;
    const sources = [...network.creators.entries()];
    const index = state.approvedDiscoveryIndex || 0;
    const next = sources.slice(index, index + 3);
    refreshing = true;
    try {
      await collectCandidates(next, t, false);
      state.approvedDiscoveryIndex = (index + next.length) % sources.length;
      persist();
    } finally {
      refreshing = false;
      const scanButton = document.querySelector('[data-broadcast="scanReview"]');
      if (scanButton) scanButton.disabled = false;
    }
  }

  async function collectCandidates(sources, t, manual) {
    const ids = new Map();
    let failed = 0;
    for (const [handle, creator] of sources) {
      const playlistId = networkData.uploadsPlaylists[handle];
      if (!playlistId) { failed++; continue; }
      let response;
      try {
        response = await app.request('playlistItems', { playlistId, part: 'contentDetails', maxResults: manual ? 12 : 25 });
      } catch (error) {
        if (error.status !== 404) throw error;
        failed++;
        continue;
      }
      for (const item of response.items || []) {
        const id = item.contentDetails?.videoId;
        const published = Date.parse(item.contentDetails?.videoPublishedAt);
        const watermark = Date.parse(networkData.researchThrough?.[handle]);
        const approved = state.localClearance?.[id];
        if (UTV.valid(id) && !byVideo.has(id) && (approved || manual || !(published <= watermark)) &&
            (!reviewable(state.approvedIntake?.[id]) || approved && t - Date.parse(approved.verifiedAt || approved.checkedAt) > 21 * DAY)) {
          ids.set(id, creator);
        }
      }
    }
    const entries = [...ids.keys()];
    const intake = state.approvedIntake || {};
    for (let i = 0; i < entries.length; i += 50) {
      const batch = entries.slice(i, i + 50);
      const response = await app.request('videos', { id: batch.join(','), part: 'snippet,status,contentDetails' });
      for (const id of batch) {
        const item = (response.items || []).find(video => video.id === id);
        const creator = ids.get(id);
        const approved = state.localClearance?.[id];
        const [candidate] = item?.snippet?.channelId === creator.channelId ?
          ApprovedNetwork.candidates(network, { creators: [{ handle: creator.handle, channelId: creator.channelId,
            videos: [{ ...item.snippet, ...item.contentDetails, ...item.status, id }] }] }) : [];
        const checkedAt = new Date().toISOString();
        const row = candidate && { ...candidate, foundAt: t, checkedAt,
          public: item.status?.privacyStatus === 'public' && item.status.uploadStatus === 'processed' &&
            item.snippet.liveBroadcastContent === 'none',
          ageAppropriate: Boolean(item.contentDetails && item.contentDetails.contentRating?.ytRating !== 'ytAgeRestricted') };
        if (row) intake[id] = row;
        if (approved) {
          if (row && reviewable(row)) Object.assign(approved, {
            duration: row.duration, embeddable: row.embeddable, verifiedAt: checkedAt
          });
          else delete state.localClearance[id];
          state.reviewRevision = (state.reviewRevision || 0) + 1;
        }
      }
    }
    state.approvedIntake = Object.fromEntries(Object.entries(intake).filter(([, v]) => t - v.foundAt < 29 * DAY)
      .sort((a, b) => Number(reviewable(b[1]) && !!suggestions(b[1]).length) -
        Number(reviewable(a[1]) && !!suggestions(a[1]).length) || b[1].foundAt - a[1].foundAt).slice(0, 500));
    state.skippedIntake = Object.fromEntries(Object.entries(state.skippedIntake || {}).filter(([, skipped]) => t - skipped < 29 * DAY));
    persist();
    return failed;
  }

  function exportIntake() {
    const entries = Object.values(state.approvedIntake || {});
    const url = URL.createObjectURL(new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: 'Ultimate-TV-network-intake.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function init(bridge) {
    app = bridge;
    catalogue = ProgrammeCatalogue.connect(state, persist, app.request, app.duration, app.connected);
    document.addEventListener('click', click);
    document.addEventListener('change', change);
    try {
      const [register, snapshot] = await Promise.all(['programme-register.json', 'network-catalogue.json'].map(async file => {
        const response = await fetch('./' + file);
        if (!response.ok) throw Error('Could not load ' + file);
        return response.json();
      }));
      network = ApprovedNetwork.compile({ ...register, activeOccurrences: snapshot.activeOccurrences || [] });
      networkData = snapshot;
      byVideo = new Map(snapshot.videos.map(v => [v.id, v]));
      master = { channels: register.channels.map(channel => ({ channel,
        creators: register.approvedCreators.filter(c => c.primaryChannel === channel.number) })) };
      // Keep the retired station's saved records for historical reporting.
      const preferred = state.lastTuned || channel;
      channel = preferred === '402' ? '401' : byNumber(preferred) ? preferred : '101';
      schedule();
      tick();
      setInterval(tick, 15000);
    } catch (err) { error = err.message; }
    if (app.page() === 'TV Guide' || app.page() === 'Settings') app.render();
  }
  function library(saved, history, known) {
    if (!catalogue) return '';
    const rows = catalogue.list().filter(row => !known.has(row.id) &&
      (saved.includes(row.id) || history[row.id]?.time) && UTV.eligible(row, Date.now()));
    if (!rows.length) return '';
    return '<h2>Reviewed broadcast programmes</h2><ul class="broadcast-guide">' +
      rows.map(row => '<li>' + button('ondemand', row.title, row.id) + '</li>').join('') + '</ul>';
  }
  return { init, render, library, reviewPanel };
})();
