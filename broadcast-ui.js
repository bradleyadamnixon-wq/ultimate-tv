const Broadcast = (() => {
  const DAY = 86400000;
  const SCHEDULE_REVISION = 'approved-network-v018-14';
  let network, networkData, byVideo;
  let auditRecords = [], auditError = '', auditOpen = false;
  const auditOptions = { 'audit-date': 'today', 'audit-station': '', 'audit-format': 'json' };
  const STORE = 'ultimate-tv-broadcast-v2';
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
  const uploadTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'medium'
  });
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'short' });
  const labels = { programme: 'Programme', marathon: 'Marathon', full: 'Full episode', standalone: 'Standalone', documentary: 'Documentary',
    archive: 'Archive', archive_repeat: 'Archive repeat', block_rerun: 'Block rerun', highlight: 'Highlights', analysis: 'Post-match analysis', clip: 'Short clip', recording: 'Livestream recording',
    premiere: 'Premiere', upcoming: 'Upcoming event', live: 'Confirmed live', unavailable: 'Unavailable',
    off_air: 'Off Air', repeat: 'Library repeat', filler: 'Filler', intermission: 'Intermission' };
  const defaults = { videos: {}, review: {}, sources: {}, playlists: {}, quota: {}, series: [],
    config: null, schedule: null, ledger: [], aired: {}, reminders: [] };
  let state;
  try { state = { ...defaults, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; }
  catch { state = structuredClone(defaults); }

  let master, catalogue, app, error = '', channel = '101', day = 0;
  let lastNow = 0, lastDiscovery = 0, lastDiscoveryCycle = '', tuneTimer, tuneBoundary, joined = false;
  let previewStation, previewVariant = 'sting';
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
    const cleared = [...networkData.videos, ...Object.values(state.localClearance || {}).filter(v => !byVideo.has(v.id))]
      .filter(ApprovedNetwork.cleared);
    const startDay = cleared.reduce((earliest, row) => {
      const approved = Date.parse(row.approvedAt);
      return Number.isFinite(approved) ? Math.min(earliest, UTV.civil(approved)) : earliest;
    }, visibleFrom);
    const settings = { firstDay: startDay, visibleFrom, episodeHistory: state.episodeHistory,
      days: Math.round((today + 7 * DAY - startDay) / DAY) };
    let plan = ApprovedNetwork.plan(network, cleared, settings);
    // Recover already-reviewed uploads from the previous build when the day has no programmes.
    const civilDate = new Date(today).toISOString().slice(0, 10);
    const emptyStations = new Set(Object.entries(plan.channels).filter(([, rows]) =>
      !rows.some(row => row.id && row.broadcastDate === civilDate)).map(([number]) => number));
    if (emptyStations.size) {
      const cutoff = UTV.at(today, 0);
      const recovery = cleared.filter(row => row.reviewed && !row.admissionCutoff &&
        Number.isFinite(Date.parse(row.approvedAt)) && UTV.civil(Date.parse(row.approvedAt)) === today &&
        Date.parse(row.publishedAt) < cutoff &&
        row.matches.some(id => emptyStations.has(network.definitions.get(id)?.channel)));
      if (recovery.length) {
        for (const row of recovery) {
          if (state.localClearance?.[row.id] === row) {
            row.admissionCutoff = cutoff;
            row.manualBootstrap = cutoff;
          }
        }
        plan = ApprovedNetwork.plan(network, cleared, settings);
      }
    }
    const history = new Map((state.approvedHistory || []).map(row => [row.channel + ':' + row.start, row]));
    for (const row of [...(saved?.ledger || []), ...plan.ledger]) {
      if (row.end <= t && row.end >= t - 30 * DAY) history.set(row.channel + ':' + row.start, row);
    }
    state.approvedHistory = [...history.values()].filter(row => row.end >= t - 30 * DAY);
    state.approvedSchedule = { ...plan, ledger: plan.ledger.filter(row => row.end >= t - 30 * DAY), day: today, version, preparedAt: t, replaySettings: structuredClone(settings) };
    persist();
    saveAudit(state.approvedSchedule, today, t);
    return state.approvedSchedule;
  }

  function current(number, t) {
    return UTV.current(schedule(false, t), number, t);
  }

  function render() {
    return master ? guide() : '<p role="status">' + (error ? e(error) : 'Loading TV Guide…') + '</p>';
  }

  function change(event) {
    const { dataset, value, checked, id } = event.target;
    if (Object.hasOwn(auditOptions, id)) {
      auditOptions[id] = value;
      return;
    }
    if (dataset.identAudio) {
      StationIdent.update(dataset.identAudio, dataset.identAudio === 'volume' ? value : checked);
      return;
    }
    if (!master) return;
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
    if (task === 'downloadSchedule') return downloadSchedule();
    if (task === 'downloadCatalogue') return downloadCatalogue();
    if (task === 'previewIdent') return previewIdent();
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
    if (task === 'catchUp') {
      const t = Date.now();
      const row = lastProgramme(id, schedule(false, t), t);
      if (row) app.play({ id: row.id, title: row.title, description: 'Catch-up', offset: 0 });
      return;
    }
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

  function identSettings() {
    if (!master) return '';
    const audio = StationIdent.preferences();
    return `<section class="panel" id="ident-settings"><h2>Station idents</h2>
      <p><label><input type="checkbox" data-ident-audio="enabled" ${audio.enabled ? 'checked' : ''}> Play ident music</label></p>
      <p><label><input type="checkbox" data-ident-audio="extended" ${audio.extended ? 'checked' : ''}> Play music during longer intermissions</label></p>
      <p><label>Ident music volume <input type="range" min="0" max="1" step=".05" value="${e(audio.volume)}" data-ident-audio="volume"></label></p>
      <div class="toolbar"><label>Station <select id="ident-station">${guideChannels(previewStation || channel)}</select></label>
      <label>Ident <select id="ident-variant">${option('sting', 'Four-second sting', previewVariant)}
      ${option('loop', 'Intermission loop', previewVariant)}${option('full', 'Full closedown ident', previewVariant)}</select></label>
      ${button('previewIdent', 'Preview ident')}</div>
    </section>`;
  }

  function identScreen(number, kind, start, end, later, now, fullSeconds = 0, preview = false) {
    const next = later[0];
    const elapsed = Math.max(0, (now - start) / 1000);
    const sports = ['101', '102', '103'].includes(number);
    const image = next && UTV.valid(next.id) && !(sports && app.hideSpoilers());
    return `<section class="station-ident ident-${kind}${kind === 'off_air' ? ' overtime-closedown' : ''}"
        data-ident-station="${number}" style="--ident-elapsed:-${elapsed}s;--ident-full:${fullSeconds}s">
      <div class="ident-decoration" aria-hidden="true"></div>
      <div class="ident-content">
        <span class="station-ident-logo">${channelLogo(number)}</span>
        ${kind === 'sting' ? (next ? `<p>Up next · ${e(next.title)}</p>` : '') : `
          ${kind === 'off_air' ? '<strong>OFF AIR</strong>' : '<p>Intermission</p>'}
          <p><time class="station-clock" aria-label="UK time">${time.format(now)}</time> UK
            · <span data-ident-countdown>${countdown((kind === 'off_air' ? end : next?.start || end) - now)}</span></p>
          ${kind === 'off_air' ? `<p>Back at ${time.format(end)} UK time</p>
            ${number === '103' || preview ? '' : button('tune', 'Watch Overtime Gold', '103')}` : ''}
          ${next ? `<div class="ident-preview">
            ${image ? `<img src="https://i.ytimg.com/vi/${next.id}/mqdefault.jpg" alt="" onerror="this.hidden=true">` : ''}
            <p><b>${kind === 'off_air' ? 'After reopening' : 'Up next'}</b> ${e(next.title)} · ${time.format(next.start)} UK</p></div>` : ''}
          ${later.length > 1 ? '<p class="ident-later" data-ident-later></p>' : ''}`}
      </div>
    </section>`;
  }

  function countdown(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(seconds / 60);
    return [Math.floor(minutes / 60), minutes % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
  }

  function previewIdent() {
    const number = document.getElementById('ident-station')?.value;
    const kind = document.getElementById('ident-variant')?.value;
    if (!byNumber(number)) return;
    const asset = StationIdent.assetFor({ number, kind });
    if (!asset) return app.notice('This station soundtrack is unavailable.');
    previewStation = number;
    previewVariant = kind;
    StationIdent.unlock();
    clearInterval(tuneTimer);
    clearTimeout(tuneBoundary);
    joined = false;
    const start = Date.now(), end = start + asset.durationSeconds * 1000;
    app.play({ title: byNumber(number).channel.name + ' ident preview',
      screen: identScreen(number, kind === 'loop' ? 'intermission' : kind === 'full' ? 'off_air' : 'sting',
        start, end, [], start, kind === 'full' ? asset.durationSeconds : 0, true) });
    StationIdent.start({ number, kind, start, end });
  }

  function tune(number, restart = false, timeline = false) {
    if (!byNumber(number)) return;
    StationIdent.unlock();
    channel = number;
    if (state.lastTuned !== number) {
      state.lastTuned = number;
      persist();
    }
    const now = Date.now();
    const p = current(number, now);
    const row = p?.id && entry(p.id);
    const available = ApprovedNetwork.cleared(row);
    joined = true;
    const controls = `<div class="tvremote">${channelLogo(number)}<label>Channel <select data-field="tuner">${guideChannels(number)}</select></label>
      ${button('adjacent', '‹ CH −', '-1')} ${button('adjacent', 'CH + ›', '1')}
      ${available && p.kind !== 'live' ? button('restart', 'Start over', number) : ''}
      <button data-act="broadcastfull">⛶ Full screen</button></div>`;
    const closedown = p?.kind === 'off_air';
    const ident = p?.kind === 'ident' || p?.kind === 'intermission';
    const later = p ? schedule(false, now).channels[number].filter(row => row.id && row.start >= p.end).slice(0, 5) : [];
    const upcoming = later[0];
    const firstTicker = tickerItem(number, 0, now, upcoming);
    let tickerPosition = 0, nextTickerAt = now + 8000;
    const branding = `<div class="player-station-brand">
      <time class="station-clock" aria-label="UK time">${time.format(now)}</time>
      <button class="secondary station-controls-toggle" data-act="broadcastcontrols" aria-expanded="false">Controls</button>
      <div class="station-ticker"><b>${e(firstTicker.label)}</b><span class="station-ticker-window">
        <span>${e(firstTicker.title)}</span></span></div>
      ${channelLogo(number)}
    </div>`;
    const kind = p?.kind === 'ident' ? 'sting' : p?.kind;
    const fullSeconds = closedown && timeline && now - p.start < 1500 ?
      StationIdent.assetFor({ number, kind: 'full' })?.durationSeconds || 0 : 0;
    const signOff = fullSeconds && p.start + fullSeconds * 1000 <= p.end ? fullSeconds : 0;
    const screen = ident || closedown ? identScreen(number, kind, p.start, p.end, later, now, signOff) : '';
    const description = closedown || ident ? '' : available ? [labels[p.kind], programmeDetails(p, row), p.description].filter(Boolean).map(e).join(' · ') :
      'Intermission · ' + e(p?.block || byNumber(number).channel.name);
    app.play({
      controls, screen, branding, title: available || screen ? p.title : 'Intermission', description,
      id: available ? p.id : null, offset: restart || !p || p.kind === 'live' ? 0 : (now - p.start) / 1000,
      live: p?.kind === 'live', observe: available ? status => observeSchedule(p, status) : null, fallback: available || screen ? '' : p?.id ?
        'This programme is temporarily unavailable.' : 'No playable programme fits this slot.'
    });
    if (ident) StationIdent.start({ number, kind: kind === 'sting' ? 'sting' : 'loop', start: p.start, end: p.end });
    if (signOff) StationIdent.start({ number, kind: 'full', start: p.start, end: p.start + signOff * 1000 });
    if (p && !closedown) {
      const following = schedule(false, now).channels[number].find(row => row.start === p.end);
      if (following?.kind === 'ident') StationIdent.preload(number, 'sting');
      if (following?.kind === 'off_air') StationIdent.preload(number, 'full');
    }
    clearInterval(tuneTimer);
    clearTimeout(tuneBoundary);
    const key = JSON.stringify([p?.id, p?.start, p?.kind, Boolean(available)]);
    const update = () => {
      if (!document.getElementById('broadcast-player')) {
        clearInterval(tuneTimer);
        clearTimeout(tuneBoundary);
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
      const count = panel.querySelector('[data-ident-countdown]');
      if (count) count.textContent = countdown((closedown ? p.end : upcoming?.start || p.end) - t);
      const nextLater = panel.querySelector('[data-ident-later]');
      if (nextLater) {
        const item = later[1 + Math.floor(t / 8000) % (later.length - 1)];
        nextLater.textContent = 'Later · ' + time.format(item.start) + ' UK · ' + item.title;
      }
      const eligible = Boolean(next?.id && ApprovedNetwork.cleared(entry(next.id)));
      if (JSON.stringify([next?.id, next?.start, next?.kind, eligible]) !== key) tune(number, false, !closedown);
    };
    tuneTimer = setInterval(update, 1000);
    if (p && Number.isFinite(p.end)) tuneBoundary = setTimeout(update, Math.max(0, p.end - Date.now()));
    update();
  }

  function lastProgramme(number, plan, t) {
    const cutoff = UTV.at(UTV.civil(t), 0);
    const scheduled = plan.channels[number]?.findLast(row => row.id && row.end <= t &&
      ApprovedNetwork.eligible(entry(row.id), cutoff, false) &&
      ApprovedNetwork.fresh(network, network.definitions.get(row.programmeId), entry(row.id), t));
    if (scheduled) return scheduled;
    const future = new Set(plan.channels[number]?.filter(row => row.start > t).map(row => row.id));
    const pool = [...byVideo.values(), ...Object.values(state.localClearance || {})];
    for (const row of pool) {
      if (row.sequence || row.kind === 'marathon' || future.has(row.id) ||
          !ApprovedNetwork.eligible(row, cutoff, false)) continue;
      const def = row.matches.map(id => network.definitions.get(id)).find(item => item?.channel === number &&
        !item.episodeOrder && (!/live|conditional|seasonal|special|sequential|fixed_archive|dynamic/.test(item.mode || '') ||
          number === '101' && ApprovedNetwork.isFootballHighlights(row, item.id) &&
          Date.parse(row.publishedAt) >= UTV.at(UTV.civil(t) - 2 * DAY, 0)) &&
        !/conditional|overnight|after midnight/i.test(item.placement || '') &&
        ApprovedNetwork.supports(row, item, network) && ApprovedNetwork.fresh(network, item, row, t) &&
        ApprovedNetwork.seasonActive(network, item, ScheduleAudit.civilDate(UTV.civil(t))));
      if (def) return { id: row.id, title: def.name };
    }
    return null;
  }

  function programmeDetails(row, video) {
    if (!video) return '';
    const uploaded = Date.parse(video.publishedAt);
    const original = ApprovedNetwork.verifiedOriginalDate(video);
    const elapsed = Math.floor((row.start - uploaded) / 3600000);
    const age = Number.isFinite(elapsed) ? elapsed >= 24 ? Math.floor(elapsed / 24) + ' days old' : elapsed + 'h old' : '';
    const sequence = video.sequence?.verified ? video.sequence : null;
    return [
      Number.isFinite(uploaded) ? 'Uploaded ' + uploadTime.format(uploaded) + ' UK' : '',
      age, original ? 'Original date ' + original : '',
      sequence ? ['season-' + (sequence.runOrder ?? '') === sequence.run ? 'Series ' + sequence.runOrder : '',
        'Episode ' + sequence.position].filter(Boolean).join(' · ') : ''
    ].filter(Boolean).join(' · ');
  }

  function creatorDiscovery() {
    return [...network.creators.values()].map(creator => {
      const row = state.creatorScan?.[creator.handle.toLowerCase()];
      const counts = Object.values(row?.items || {});
      return { handle: creator.handle, channelId: creator.channelId, oldestUpload: row?.oldestUpload || null,
        newestUpload: row?.newestUpload || null, lastSuccessfulDiscovery: row?.lastSuccess || null,
        inspectedUploads: counts.length, inspectionCountScope: 'rolling retained metadata, up to 500 unique IDs', eligibleVideos: counts.filter(v => v > 1).length,
        classifiedVideos: counts.filter(v => v === 3).length, heldForReview: counts.filter(v => v === 2).length,
        hasMoreHistoricalPages: row?.hasMore ?? null };
    });
  }

  function recordInspected(creator, id, row) {
    const records = state.creatorScan ||= {};
    const handle = creator.handle.toLowerCase();
    const summary = records[handle] ||= { items: {} };
    delete summary.items[id];
    summary.items[id] = ApprovedNetwork.cleared(row) ? 3 : row && reviewable(row) ? 2 : 1;
    const seen = Object.keys(summary.items);
    if (seen.length > 500) delete summary.items[seen[0]];
    const published = row?.publishedAt;
    if (Number.isFinite(Date.parse(published))) {
      if (!summary.oldestUpload || Date.parse(published) < Date.parse(summary.oldestUpload)) summary.oldestUpload = published;
      if (!summary.newestUpload || Date.parse(published) > Date.parse(summary.newestUpload)) summary.newestUpload = published;
    }
  }

  function auditCatalogue() {
    const records = new Map(Object.entries(state.approvedIntake || {}));
    for (const [id, row] of Object.entries(state.localClearance || {})) {
      records.set(id, { ...records.get(id), ...row });
    }
    for (const [id, row] of byVideo) records.set(id, { ...records.get(id), ...row });
    return [...records.values()].map(row => ({ ...row, matches: ApprovedNetwork.effectiveMatches(network, row) }));
  }

  function makeAudit(civil, plan, preparedAt) {
    const catalogue = auditCatalogue();
    const date = ScheduleAudit.civilDate(civil);
    const previous = auditRecords.filter(row => row.broadcastDate < date && row.latest)
      .sort((a, b) => a.broadcastDate.localeCompare(b.broadcastDate)).at(-1);
    return ScheduleAudit.build({ civil, plan, network, register: network.register, catalogue,
      opening: ApprovedNetwork.opening, engine: SCHEDULE_REVISION, preparedAt,
      eligible: (row, cutoff) => ApprovedNetwork.eligible(row, cutoff, false), discovery: state.auditDiscovery, creatorDiscovery: creatorDiscovery(),
      growth: previous ? catalogue.length - previous.latest.catalogueSize : null });
  }

  function saveAudit(plan, civil, stamp) {
    const date = ScheduleAudit.civilDate(civil);
    const existing = auditRecords.find(row => row.broadcastDate === date);
    if (existing?.latest?.scheduleRevision === plan.version) return;
    const snapshot = makeAudit(civil, plan, stamp);
    if (existing) existing.latest = snapshot;
    else auditRecords.push({ broadcastDate: date, latest: snapshot, original: snapshot });
    ScheduleAudit.save(snapshot).catch(() => { auditError = 'Could not save schedule history in this browser.'; });
  }

  function observeSchedule(row, status) {
    ScheduleAudit.observe(row, status, Date.now()).catch(() => {
      auditError = 'Could not save playback observations in this browser.';
    });
  }

  function auditPanel(now) {
    const today = ScheduleAudit.civilDate(UTV.civil(now));
    const snapshot = auditRecords.find(row => row.broadcastDate === today)?.latest;
    const totals = snapshot?.stations.map(row => row.summary) || [];
    const sum = field => totals.reduce((n, row) => n + (row[field] || 0), 0);
    const active = sum('commissionedReservations') - sum('inactive');
    const percent = (n, d) => d ? Math.round(100 * n / d) + '%' : 'Unavailable';
    const issueRows = snapshot?.stations.flatMap(station => station.reservations.filter(row =>
      !['fulfilled', 'delayed', 'inactive'].includes(row.outcome)).map(row => ({ ...row, channel: station.channel }))) || [];
    return `<section class="panel" id="schedule-audit"><h2>Schedule Audit</h2>
      <div class="toolbar"><label>Broadcast dates <select id="audit-date">
      ${option('today', 'Today', auditOptions['audit-date'])}
      ${option('tomorrow', 'Tomorrow (provisional)', auditOptions['audit-date'])}
      ${option('week', 'Next seven days', auditOptions['audit-date'])}${auditRecords.filter(row => row.latest && row.broadcastDate < today)
        .sort((a, b) => b.broadcastDate.localeCompare(a.broadcastDate)).map(row =>
          option(row.broadcastDate, row.broadcastDate, auditOptions['audit-date'])).join('')}</select></label>
      <label>Stations <select id="audit-station">${option('', 'All seven stations', auditOptions['audit-station'])}${guideChannels(auditOptions['audit-station'])}</select></label>
      <label>File format <select id="audit-format">${option('json', 'JSON', auditOptions['audit-format'])}${option('csv', 'CSV', auditOptions['audit-format'])}
        ${option('html', 'HTML', auditOptions['audit-format'])}</select></label>${button('downloadSchedule', 'Download Schedule')}
      ${button('downloadCatalogue', 'Download audit catalogue')}</div>
      <p>Today · ${percent(sum('fulfilled'), active)} of active reservations fulfilled ·
        ${percent(sum('programmingHoursWithinOperatingDay'), sum('operatingHours'))} programming coverage ·
        ${percent(sum('transitionHours') + sum('intermissionHours'), sum('operatingHours'))} idents ·
        ${sum('continuityWarnings')} episode continuity warnings</p>
      <p>Catalogue ${snapshot?.catalogueSize ?? '—'} · Change since last recorded day ${snapshot?.catalogueGrowth ?? '—'}
        ${snapshot?.classification ? ' · ' + snapshot.classification.unmatched + ' unmatched · ' + snapshot.classification.excluded +
          ' excluded · ' + snapshot.classification.pendingReview + ' awaiting review' : ''}</p>
      <p>Last successful preparation ${snapshot?.lastSuccessfulPreparation ? e(date.format(Date.parse(snapshot.lastSuccessfulPreparation)) + ' ' + time.format(Date.parse(snapshot.lastSuccessfulPreparation)) + ' UK') : '—'}
        ${snapshot?.discoveryError ? ' · Discovery: ' + e(snapshot.discoveryError) : ''}</p>
      ${auditError ? `<p role="status">${e(auditError)}</p>` : ''}
      <details id="audit-performance" ${auditOpen ? 'open' : ''}><summary>Station performance and missing programmes</summary><ul>${snapshot?.stations.map(station => {
        const s = station.summary;
        return `<li>${e(station.name)} · ${s.fulfilled}/${s.commissionedReservations - s.inactive} active reservations ·
          ${percent(s.programmingHoursWithinOperatingDay, s.operatingHours)} coverage</li>`;
      }).join('') || ''}</ul>
      <ul>${issueRows.map(row => `<li>${row.channel} · ${e(row.programmeName)} · ${e(row.outcomeLabel)} · ${e(row.reason)}</li>`).join('')}</ul></details>
    </section>`;
  }

  function downloadCatalogue() {
    const plan = schedule();
    const scheduled = networkData.videos.concat(Object.values(state.localClearance || {}).filter(row => !byVideo.has(row.id)))
      .filter(ApprovedNetwork.cleared);
    const candidates = new Map(auditCatalogue().map(row => [row.id, row]));
    for (const [handle, scan] of Object.entries(state.creatorScan || {})) {
      for (const id of Object.keys(scan.items)) {
        if (!candidates.has(id)) candidates.set(id, { id, handle, disposition: 'metadata_not_retained' });
      }
    }
    const payload = ScheduleAudit.catalogueExport({ plan, network, candidates: [...candidates.values()], scheduled,
      engine: SCHEDULE_REVISION, creatorDiscovery: creatorDiscovery(), discovery: state.auditDiscovery,
      eligible: (row, cutoff) => ApprovedNetwork.eligible(row, cutoff, false) });
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url,
      download: 'Ultimate-TV-Audit-Catalogue-' + payload.broadcastDate + '.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function downloadSchedule() {
    const choice = document.getElementById('audit-date').value;
    const station = document.getElementById('audit-station').value;
    const format = document.getElementById('audit-format').value;
    const now = Date.now(), today = UTV.civil(now);
    const dates = choice === 'week' ? Array.from({ length: 7 }, (_, i) => today + i * DAY) :
      [choice === 'today' ? today : choice === 'tomorrow' ? today + DAY : Date.parse(choice)];
    const plan = schedule(false, now);
    let records = auditRecords;
    try { records = await ScheduleAudit.read(); } catch {}
    const report = ScheduleAudit.report(records, dates.map(ScheduleAudit.civilDate), ScheduleAudit.civilDate(today),
      station, selectedDay => {
        const civil = Date.parse(selectedDay);
        return makeAudit(civil, civil >= today ? plan : null, civil >= today ? plan.preparedAt : null);
      });
    const body = format === 'csv' ? ScheduleAudit.csv(report) : format === 'html' ?
      ScheduleAudit.html(report) : JSON.stringify(report, null, 2);
    const mime = { json: 'application/json', csv: 'text/csv', html: 'text/html' }[format];
    const url = URL.createObjectURL(new Blob([body], { type: mime + ';charset=utf-8' }));
    const stamp = dates.map(ScheduleAudit.civilDate);
    Object.assign(document.createElement('a'), { href: url,
      download: 'Ultimate-TV-Schedule-' + stamp[0] + (stamp.length > 1 ? '-to-' + stamp.at(-1) : '') +
        (station ? '-' + station : '') + '.' + format }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function coverage(plan, start, end) {
    const catalogue = [...new Map([...Object.entries(state.localClearance || {}), ...byVideo]).values()];
    const eligible = catalogue.filter(row => ApprovedNetwork.eligible(row, start, false));
    const clockMinutes = (rows, test) => Math.round(rows.filter(test).reduce((sum, row) =>
      sum + Math.max(0, Math.min(row.end, end) - Math.max(row.start, start)), 0) / 60000);
    return `<details class="panel"><summary>Schedule coverage</summary>
      <p>${date.format(start)} · UK time · eligible catalogue on this device</p>
      <ul>${master.channels.map(station => {
        const number = room(station);
        const rows = plan.channels[number];
        const count = eligible.filter(row => row.matches.some(id => network.definitions.get(id)?.channel === number)).length;
        const scheduled = clockMinutes(rows, row => row.id);
        const gaps = clockMinutes(rows, row => row.kind === 'intermission');
        return `<li><b>${number} · ${e(station.channel.name)}</b> · ${count} eligible matches · ${scheduled} min scheduled · ${gaps} min gaps</li>`;
      }).join('')}</ul></details>`;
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
        <p><b>Up Next</b> ${e(on?.kind === 'off_air' ? 'Back at ' + time.format(on.end) + ' UK time' : upcoming ? time.format(upcoming.start) + ' UK · ' + upcoming.title +
          (UTV.civil(upcoming.start) !== UTV.civil(now) ? ' (' + date.format(upcoming.start) + ')' : '') : 'Intermission')}</p>
        ${button('tune', 'Tune in', n)}
        ${!on?.id && lastProgramme(n, p, now) ? button('catchUp', 'Watch a programme', n) : ''}</article>`;
    });
    const hasProgrammes = programmesToday(p, now);
    const gaps = p.unavailable.filter(row => row.channel === channel && row.target >= start && row.target < end);
    const diagnostics = gaps.length ? `<details class="panel"><summary>Unfilled programme slots (${gaps.length})</summary>
      <ul>${gaps.map(row => `<li>${time.format(row.target)} · ${e(network.definitions.get(row.id)?.name || row.id)}
      — ${e(row.reason || 'No eligible edition available for this block.')}</li>`).join('')}</ul></details>` : '';
    const setup = !hasProgrammes ? `<section class="panel"><h2>Fill your TV Guide</h2>
      <p role="status">${e(reviewMessage || (app.connected() ?
        'Checking eligible uploads for today’s UK schedule.' : 'Connect your YouTube Data API key in Settings to build today’s schedule.'))}</p>
      <div class="toolbar">${button('openReview', 'Review programmes')}</div></section>` : '';
    const rows = p.channels[channel].filter(row => row.kind !== 'ident' && row.end > start && row.start < end);
    const timetable = rows.map(row => `<li><time>${time.format(row.start)}–${time.format(row.end)}</time>
      <strong>${e(row.blockTitle && row.blockTitle !== row.title ? row.blockTitle + ' · ' + row.title : row.title)}</strong>
      ${row.id ? ' · ' + e([labels[row.kind], row.delaySeconds >= 60 ? 'Delayed ' + Math.floor(row.delaySeconds / 60) + ' min' : ''].filter(Boolean).join(' · ')) : ''}
      ${row.id ? '<p>' + e([programmeDetails(row, entry(row.id)), row.description].filter(Boolean).join(' · ')) + '</p>' : ''}
      ${row.id && row.start > now ? button('remind', state.reminders.some(r => r.n === channel && r.start === row.start) ?
        'Remove reminder' : 'Remind me', channel + ':' + row.start) : ''}</li>`).join('');
    return `<h1>TV Guide</h1>${auditPanel(now)}${setup}<div class="broadcast-grid broadcast-channel-list">${lines.join('')}</div>
      <h2>Seven-day guide</h2><div class="toolbar"><select aria-label="Channel" data-field="channel">${guideChannels(channel)}</select>
      <select aria-label="Day" data-field="day">${Array.from({ length: 7 }, (_, i) =>
        option(String(i), date.format(UTV.at(UTV.civil(now) + i * DAY, 0)), String(day))).join('')}</select>
      <span>UK time</span></div>
      <ol class="broadcast-guide">${timetable || '<li>No remaining slots for this day.</li>'}</ol>${coverage(p, start, end)}${diagnostics}`;
  }

  function programmesToday(plan, t) {
    const today = new Date(UTV.civil(t)).toISOString().slice(0, 10);
    return Object.values(plan.channels).some(rows => rows.some(row => row.id && row.broadcastDate === today));
  }

  function tick() {
    if (!master) return;
    const t = Date.now();
    const plan = schedule(false, t);
    const history = new Map((state.approvedHistory || []).map(row => [row.channel + ':' + row.start, row]));
    const previousCount = history.size;
    for (const row of plan.ledger) {
      if (row.end <= t && row.end >= t - 30 * DAY) history.set(row.channel + ':' + row.start, row);
      if (row.end <= t && row.progression) {
        const { key, next } = row.progression;
        const progress = state.episodeHistory ||= {};
        if (!progress[key] || next > progress[key].next) {
          progress[key] = { broadcastDate: row.broadcastDate, next };
        }
      }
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
    if (t - lastNow >= 15000 && !document.hidden) {
      lastNow = t;
      if (app.page() === 'TV Guide' && !joined) app.render();
      const bootstrap = !programmesToday(plan, t);
      if (app.connected() && (bootstrap || app.autoDiscover())) scanReview(true, bootstrap);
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
      <p>Strong matches qualify automatically. Review uncertain matches here. The catalogue is stored in this browser.</p>
      <p>${Object.values(state.localClearance || {}).filter(row => row.clearance === 'programme-rule').length} matched automatically · ${queue.length} to review</p>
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
    const plan = schedule();
    const today = new Date(UTV.civil(Date.now())).toISOString().slice(0, 10);
    const todayRow = Object.values(plan.channels).flat().find(item => item.id === id && item.broadcastDate === today);
    reviewMessage = todayRow ? 'Approved and scheduled for today at ' + time.format(todayRow.start) + ' UK time.' :
      'Approved for this device. It can air when a matching slot is available.';
    refreshReview();
  }

  async function scanReview(automatic = false, bootstrap = !programmesToday(schedule(), Date.now())) {
    if (refreshing || !app.connected()) return;
    const now = Date.now();
    const day = UTV.civil(now);
    const cutoff = UTV.at(day, 0);
    const refreshDay = now < UTV.at(day, 4 * 60) ? day - DAY : day;
    const slot = bootstrap ? 'bootstrapScan' : 'editorialScan2';
    const cycle = bootstrap ? day : refreshDay;
    const previous = state[slot];
    const cycleKey = slot + ':' + cycle;
    if (automatic && (previous?.completedDay === cycle ||
        lastDiscoveryCycle === cycleKey && now - lastDiscovery < 15 * 60000)) return;
    lastDiscovery = now;
    lastDiscoveryCycle = cycleKey;
    const resume = automatic && previous?.day === cycle ? previous : { day: cycle, index: 0, failed: 0 };
    state[slot] = resume;
    refreshing = true;
    const sources = [...network.creators.entries()];
    try {
      for (let index = resume.index; index < sources.length; index += 3) {
        reviewMessage = `Checking creators ${index + 1}–${Math.min(index + 3, sources.length)} of ${sources.length}…`;
        const status = document.querySelector('#network-review [role="status"]');
        if (status) status.textContent = reviewMessage;
        const scanButton = document.querySelector('[data-broadcast="scanReview"]');
        if (scanButton) scanButton.disabled = true;
        resume.failed += await collectCandidates(sources.slice(index, index + 3), Date.now(), { cutoff, bootstrap });
        resume.index = index + 3;
        persist();
      }
      resume.completedDay = cycle;
      state.auditDiscovery = { lastSuccess: new Date().toISOString(), error: resume.failed ?
        resume.failed + ' source playlists unavailable' : null };
      if (bootstrap && refreshDay === day) state.editorialScan2 = { day, completedDay: day };
      const plan = schedule(true);
      const stationCount = Object.values(plan.channels).filter(rows => rows.some(row =>
        row.id && row.broadcastDate === new Date(day).toISOString().slice(0, 10))).length;
      const skipped = resume.failed ? ` ${resume.failed} creator playlists could not be checked.` : '';
      reviewMessage = `Scan finished. ${stationCount} of 7 stations have programmes today.${skipped}`;
      persist();
    } catch (err) {
      const reason = /^[a-z][a-zA-Z0-9_]{0,50}$/.test(err.reason || '') ? err.reason : '';
      state.auditDiscovery = { ...state.auditDiscovery, error: reason || (err.status ? 'HTTP ' + err.status : 'Scan interrupted') };
      persist();
      const detail = [err.status ? 'HTTP ' + err.status : '', reason].filter(Boolean).join(' / ');
      reviewMessage = reason === 'quotaExceeded' ? 'YouTube API quota reached. Try again after it resets.' :
        `Scan stopped after ${resume.index} of ${sources.length} sources${detail ? ' (' + detail + ')' : ''}. Check the YouTube API connection and try again.`;
    } finally {
      refreshing = false;
      refreshReview();
      if (app.page() === 'TV Guide' && !joined) app.render();
    }
  }

  async function collectCandidates(sources, t, { cutoff, bootstrap }) {
    const ids = new Map();
    let failed = 0;
    for (const [handle, creator] of sources) {
      const playlistId = networkData.uploadsPlaylists[handle];
      if (!playlistId) { failed++; continue; }
      let response;
      try {
        response = await app.request('playlistItems', { playlistId, part: 'contentDetails', maxResults: bootstrap ? 50 : 12 });
      } catch (error) {
        if (error.status !== 404) throw error;
        failed++;
        continue;
      }
      // Check the newest uploads daily and backfill one older page per batch.
      const backfill = state.archiveDiscovery || {};
      const pageToken = Object.hasOwn(backfill, handle) ? backfill[handle] : response.nextPageToken;
      let older = [];
      const needsHistory = creator.programmes.some(p => /sequential|fixed_archive/.test(p.mode || '') || p.episodeOrder);
      if (pageToken && (needsHistory || handle === sources[Math.floor(UTV.civil(t) / DAY) % sources.length][0])) {
        try {
          const page = await app.request('playlistItems', { playlistId, part: 'contentDetails', maxResults: 12, pageToken });
          older = page.items || [];
          backfill[handle] = page.nextPageToken || null;
        } catch (err) {
          if (err.status !== 400) throw err;
          delete backfill[handle];
        }
      }
      state.archiveDiscovery = backfill;
      const summaries = state.creatorScan ||= {};
      const summary = summaries[handle] ||= { items: {} };
      summary.lastSuccess = new Date(t).toISOString();
      summary.hasMore = Boolean(Object.hasOwn(backfill, handle) ? backfill[handle] : response.nextPageToken);
      if (bootstrap) {
        for (const id of networkData.bootstrapVideoIds?.[handle] || []) {
          if (UTV.valid(id) && !byVideo.has(id)) ids.set(id, creator);
        }
      }
      for (const item of [...(response.items || []), ...older]) {
        const id = item.contentDetails?.videoId;
        const approved = state.localClearance?.[id];
        if (UTV.valid(id) && !byVideo.has(id) &&
            (bootstrap || !reviewable(state.approvedIntake?.[id]) || approved && t - Date.parse(approved.verifiedAt || approved.checkedAt) > 21 * DAY)) {
          ids.set(id, creator);
        }
      }
    }
    // Recheck older editions by ID even when they have fallen off recent uploads playlists.
    const handles = new Set(sources.map(([handle]) => handle));
    const due = Object.values(state.localClearance || {}).filter(row => handles.has(row.handle) &&
      (row.editorialRules !== SCHEDULE_REVISION || t - Date.parse(row.verifiedAt || row.checkedAt) >= 21 * DAY))
      .sort((a, b) => Date.parse(a.verifiedAt || a.checkedAt) - Date.parse(b.verifiedAt || b.checkedAt));
    for (const row of due.slice(0, 50)) ids.set(row.id, network.creators.get(row.handle));
    const entries = [...ids.keys()];
    const intake = state.approvedIntake || {};
    for (let i = 0; i < entries.length; i += 50) {
      const batch = entries.slice(i, i + 50);
      const response = await app.request('videos', { id: batch.join(','), part: 'snippet,status,contentDetails' });
      for (const id of batch) {
        const item = (response.items || []).find(video => video.id === id);
        const creator = ids.get(id);
        const approved = state.localClearance?.[id];
        const row = ApprovedNetwork.classifyUpload(network, creator, item, new Date().toISOString());
        recordInspected(creator, id, row);
        if (row) intake[id] = row;
        if (approved && row && reviewable(row) && approved.reviewed) {
          Object.assign(approved, { duration: row.duration, title: row.title, kind: row.kind, flags: row.flags,
            public: row.public, uk: row.uk, ageAppropriate: row.ageAppropriate, embeddable: row.embeddable,
            editorialRules: SCHEDULE_REVISION, verifiedAt: row.checkedAt });
        } else if (ApprovedNetwork.cleared(row)) {
          const previous = approved || row;
          (state.localClearance ||= {})[id] = { ...row, editorialRules: SCHEDULE_REVISION, checkedAt: previous.checkedAt,
            approvedAt: previous.approvedAt, verifiedAt: row.checkedAt,
            admissionCutoff: previous.admissionCutoff ?? cutoff };
        } else if (approved) {
          delete state.localClearance[id];
        }
        if (approved || ApprovedNetwork.cleared(row)) state.reviewRevision = (state.reviewRevision || 0) + 1;

      }
    }
    // Retain a bounded catalogue within the browser's shared local storage budget.
    const automatic = Object.values(state.localClearance || {}).filter(row => row.clearance === 'programme-rule');
    automatic.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    for (const row of automatic.slice(1500)) delete state.localClearance[row.id];
    state.approvedIntake = Object.fromEntries(Object.entries(intake).filter(([, v]) => t - v.foundAt < 29 * DAY)
      .sort((a, b) => Number(reviewable(b[1]) && !!suggestions(b[1]).length) -
        Number(reviewable(a[1]) && !!suggestions(a[1]).length) || b[1].foundAt - a[1].foundAt).slice(0, 500));
    state.skippedIntake = Object.fromEntries(Object.entries(state.skippedIntake || {}).filter(([, skipped]) => t - skipped < 29 * DAY));
    persist();
    return failed;
  }

  function connectionChanged() {
    if (!master || !app.connected()) return;
    lastNow = 0;
    lastDiscovery = 0;
    tick();
  }

  function exportIntake() {
    const entries = Object.values(state.approvedIntake || {});
    const url = URL.createObjectURL(new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: 'Ultimate-TV-network-intake.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function init(bridge) {
    app = bridge;
    StationIdent.load().catch(() => {});
    catalogue = ProgrammeCatalogue.connect(state, persist, app.request, app.duration, app.connected);
    document.addEventListener('click', click);
    document.addEventListener('change', change);
    document.addEventListener('toggle', event => {
      if (event.target.id === 'audit-performance') auditOpen = event.target.open;
    }, true);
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
      try { auditRecords = await ScheduleAudit.read(); }
      catch { auditError = 'Schedule storage is unavailable in this browser.'; }
      const plan = schedule();
      saveAudit(plan, plan.day, plan.preparedAt || Date.now());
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
  return { init, render, library, reviewPanel, identSettings, connectionChanged };
})();
