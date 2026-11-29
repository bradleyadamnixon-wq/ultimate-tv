const Broadcast = (() => {
  const DAY = 86400000;
  const SCHEDULE_REVISION = 7;
  const STORE = 'ultimate-tv-broadcast-v2';
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'short' });
  const labels = { full: 'Full episode', standalone: 'Standalone', documentary: 'Documentary',
    archive: 'Archive', highlight: 'Highlights', analysis: 'Post-match analysis', clip: 'Short clip', recording: 'Livestream recording',
    premiere: 'Premiere', upcoming: 'Upcoming event', live: 'Confirmed live', unavailable: 'Unavailable',
    off_air: 'Off Air', repeat: 'Library repeat', filler: 'Filler', intermission: 'Intermission' };
  const defaults = { videos: {}, review: {}, sources: {}, playlists: {}, quota: {}, series: [],
    config: null, schedule: null, ledger: [], aired: {}, reminders: [] };
  let state;
  try { state = { ...defaults, ...JSON.parse(localStorage.getItem(STORE) || '{}') }; }
  catch { state = structuredClone(defaults); }

  let base, master, catalogue, app, error = '', channel = '101', day = 0, directorDay = 'Mon';
  let selectedCreator = '', selectedPlaylist = '', reviewPage = 0, simulation, simulationChannel = 'all';
  let simulationFixture = false, selectedVideo = '', lastNow = 0, lastDiscovery = 0, tuneTimer, result = '', joined = false;
  const byNumber = n => master.channels.find(c => c.channel.number === n);
  const room = c => c.channel.number;
  const creatorPool = c => room(c).startsWith('10') ? master.networkRules.sharedPools.find(p => p.id === 'overtime').handles :
    c.creators.map(x => x.handle);
  const creators = () => master.channels.flatMap(c => c.creators);
  const e = value => app.escape(value);
  const option = (value, label, selected) => `<option value="${e(value)}"${value === selected ? ' selected' : ''}>${e(label)}</option>`;
  const button = (action, label, id = '') => `<button data-broadcast="${action}" data-value="${e(id)}">${e(label)}</button>`;
  const input = (label, field, value, type = 'text') => `<label>${e(label)}<input name="${field}" type="${type}" value="${e(value)}"></label>`;
  const stationMarks = {
    '101': ['OVERTIME', 'SPORTS 1'],
    '102': ['OVERTIME', 'SPORTS 2'],
    '103': ['OVERTIME', 'GOLD'],
    '201': ['DETOUR', 'TV'],
    '301': ['SAVE', 'POINT'],
    '401': ['LAUGH', 'TRACK'],
    '402': ['THE CHAOS', 'ROOM'],
    '501': ['TIME', 'MACHINE']
  };
  const channelLogo = number => {
    const [top, bottom] = stationMarks[number];
    return `<span class="channel-logo channel-logo-${number}" aria-hidden="true">
      <span>${top}</span><strong>${bottom}</strong></span>`;
  };
  const guideChannels = selected => master.channels.map(c => option(room(c), c.channel.number + ' · ' + c.channel.name, selected)).join('');
  const path = id => 'https://www.youtube.com/watch?v=' + encodeURIComponent(id);
  const normalizedTitle = title => title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const fresh = row => row?.checked > Date.now() - 30 * DAY;
  const entry = id => catalogue.get(id);
  const selection = name => document.querySelector('[data-field="' + name + '"]');
  const value = name => selection(name)?.value.trim() || '';

  function persist() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); }
    catch { app.notice('Broadcast storage is full or unavailable. Recent changes may be lost on reload.'); }
  }

  function validate(config) {
    UTV.validate(config);
    const expected = new Map(base.channels.map(c => [room(c), c.creators.map(x => UTV.H(x.handle)).sort().join(',')]));
    for (const c of config.channels) {
      if (c.creators.map(x => UTV.H(x.handle)).sort().join(',') !== expected.get(room(c))) {
        throw Error('Master creator rosters must be preserved.');
      }
      for (const rows of Object.values(c.week)) for (const b of rows) {
        if (b.priority !== undefined && (!Number.isInteger(b.priority) || b.priority < 0 || b.priority > 100)) {
          throw Error('Priority must be an integer from 0 to 100.');
        }
        if (b.enabled !== undefined && typeof b.enabled !== 'boolean') throw Error('Invalid enabled setting.');
        if (b.seriesKey && !state.series.some(s => s.key === b.seriesKey && b.handles.some(h => UTV.H(h) === UTV.H(s.handle)))) {
          throw Error('Assigned series must belong to a block creator.');
        }
        const h = b.handles.map(UTV.H);
        if (h.includes('transformers') && (room(c) !== '401' || UTV.min(b.end) > 120)) {
          throw Error('Transformers is restricted to 00:00–02:00 on Laugh Track.');
        }
      }
    }
    const sports = x => x.networkRules.sharedPools.find(p => p.id === 'overtime').handles.map(UTV.H).sort().join(',');
    if (sports(config) !== sports(base)) throw Error('Master sports roster must be preserved.');
  }

  function configure(config) {
    validate(config);
    master = config;
    state.config = config;
    schedule(true);
  }

  const finishAt = t => UTV.at(UTV.civil(t) + 7 * DAY, 0);
  let updatingDay = null;
  const updating = t => updatingDay === UTV.civil(t);
  const sportsHandles = () => master.networkRules.sharedPools.find(pool => pool.id === 'overtime')
    .handles.filter(handle => UTV.H(handle) !== 'awaydaysfootball');

  async function updateSports(t = Date.now(), retry = false) {
    const today = UTV.civil(t);
    if (updatingDay !== null || (!retry && state.dailyBuilt === today)) return;
    updatingDay = today;
    if (app.page() === 'TV Guide') app.render();
    try {
      let failure = '';
      if (app.connected()) {
        for (const handle of sportsHandles()) {
          try { await catalogue.scan(handle, true, UTV.at(today - DAY, 0)); }
          catch (err) {
            failure = 'The upload check was incomplete. Using reviewed cached uploads and archives.';
            if (/quota|API key|permission/i.test(err.message)) break;
          }
        }
      } else {
        failure = 'YouTube is disconnected. Using reviewed cached uploads and archives.';
      }
      if (UTV.civil(Date.now()) !== today) return;
      publishSports(Date.now(), failure);
    } finally {
      updatingDay = null;
      if (app.page() === 'TV Guide') app.render();
    }
  }

  function publishSports(t, notice = state.dailyNotice) {
    const today = UTV.civil(t);
    const preserveOnAir = state.dailyBuilt === today;
    schedule(true, t, { rebuildSports: true, preserveOnAir });
    state.dailyBuilt = today;
    state.dailyNotice = notice;
    persist();
  }

  function scheduledVideo(row, subscription) {
    if (!row) return null;
    const handle = UTV.H(row.handle);
    const unreviewed = subscription && row.approved === undefined;
    const archive = unreviewed && ['wwevault', 'wcw'].includes(handle);
    const aaa = unreviewed && handle === 'wwe' && /^full episode:\s*lucha libre aaa\b/i.test(row.title);
    return { ...row, subscription, kind: archive ? 'archive' : aaa ? 'full' : row.kind, aaaReplay: aaa || row.aaaReplay };
  }

  function scheduledVideos() {
    const active = new Set((app.activeHandles?.() || []).map(UTV.H));
    return catalogue.list().map(row => scheduledVideo(row, active.has(UTV.H(row.handle))));
  }

  function schedule(rebuild = false, t = Date.now(), { rebuildSports = false, preserveOnAir = false } = {}) {
    const old = state.schedule;
    rebuild ||= Boolean(old && old.revision !== SCHEDULE_REVISION);
    if (!rebuild && old?.day === UTV.civil(t) && old.finish >= finishAt(t)) return old;
    const today = UTV.civil(t), tomorrow = UTV.at(today + DAY, 0);
    const starts = {};
    const preserved = {};
    const ledger = new Map(state.ledger.map(p => [p.channel + ':' + p.start, p]));
    for (const c of master.channels) {
      const n = room(c);
      const rows = old?.channels[n] || [];
      for (const p of rows) {
        if (p.end <= t && p.id) {
          if (!p.interrupted && !p.catchup && scheduleEligible(p, t)) state.aired[p.id] = true;
          if (p.end > t - 7 * DAY) ledger.set(n + ':' + p.start, { ...p, channel: n });
        }
      }
      preserved[n] = rows.filter(p => {
        if (p.end <= t) return false;
        if (UTV.dailyChannel(n)) return old?.revision === SCHEDULE_REVISION && old.day === today &&
          p.start < tomorrow && ((!rebuildSports && state.dailyBuilt === today) ||
            (preserveOnAir && p.start <= t && p.id && scheduleEligible(p, t)));
        return !rebuild || (p.start <= t && p.id && scheduleEligible(p, t));
      });
      starts[n] = preserved[n].at(-1)?.end || t;
    }
    state.ledger = [...ledger.values()].filter(p => p.end > t - 7 * DAY);
    const prior = [...state.ledger, ...Object.entries(preserved).flatMap(([n, rows]) => rows.map(row => ({ ...row, channel: n })))];
    const cursors = Object.fromEntries(state.series.map(s => {
      const next = s.ids.findIndex(id => !state.aired[id]);
      return [s.key, next < 0 ? s.ids.length : next];
    }));
    const start = Math.min(...Object.values(starts));
    const next = UTV.plan(master, scheduledVideos(), state.series, start, t, prior,
      { finish: finishAt(t), starts, cursors, history: app.history(), dailySports: true, subscriptionMode: true, idents: true });
    for (const n of Object.keys(preserved)) next.channels[n] = [...preserved[n], ...next.channels[n]];
    next.start = Math.min(t, ...Object.values(preserved).filter(rows => rows.length).map(rows => rows[0].start));
    next.revision = SCHEDULE_REVISION;
    next.day = today;
    state.schedule = next;
    persist();
    return next;
  }

  function liveEvents(t = Date.now(), rows = catalogue.list()) {
    return UTV.allocateLive(rows, master.networkRules.sharedPools.find(x => x.id === 'overtime').handles, t);
  }

  function finished(id, t) {
    return state.aired[id] || Object.values(state.schedule?.channels || {}).some(rows =>
      rows.some(row => row.id === id && row.end <= t && !row.interrupted && !row.catchup));
  }

  function scheduleEligible(p, t) {
    const row = entry(p.id);
    const video = scheduledVideo(row, row && app.sourceActive?.(row.handle));
    if (!UTV.eligible(video, t, true)) return false;
    if (video.afterEpisode && !finished(video.afterEpisode, t)) return false;
    const series = state.series.find(s => s.ids.includes(p.id));
    return !series || series.ids.slice(0, series.ids.indexOf(p.id)).every(id => finished(id, t));
  }

  function current(number, t) {
    if (UTV.dailyChannel(number) && UTV.parts(t).hour >= 6 && updating(t)) {
      return { kind: 'updating', title: 'Updating today’s schedule…', block: 'Overtime' };
    }
    const row = UTV.current(schedule(false, t), number, t);
    if (row?.id && !scheduleEligible(row, t)) {
      return { ...row, title: 'Programme unavailable' };
    }
    return row;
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

  function tune(number, restart = false, transition = null) {
    if (!byNumber(number)) return;
    channel = number;
    const now = Date.now();
    const p = transition || current(number, now);
    const row = p?.id && entry(p.id);
    const available = row && (p.kind === 'live' || scheduleEligible(p, now));
    joined = true;
    const controls = `<div class="tvremote">${channelLogo(number)}<label>Channel <select data-field="tuner">${guideChannels(number)}</select></label>
      ${button('adjacent', '‹ CH −', '-1')} ${button('adjacent', 'CH + ›', '1')}
      ${available && p.kind !== 'live' ? button('restart', 'Start over', number) : ''}
      <button data-act="broadcastfull">⛶ Full screen</button></div>`;
    const closedown = p?.kind === 'off_air';
    const loading = p?.kind === 'updating';
    const ident = p?.kind === 'ident';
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
      ${upcoming ? `<p><b>Up next</b> ${e(upcoming.title)}</p>` : ''}</div>`
      : closedown ? `<div class="overtime-closedown"><span>${e(byNumber(number).channel.name.toUpperCase())}</span>
      <strong>OFF AIR</strong><p>Back at 06:00 UK time</p>${button('tune', 'Watch Overtime Gold', '103')}</div>`
      : loading ? '<p class="broadcast-description" role="status">Checking yesterday’s uploads and preparing both channels…</p>' : '';
    const description = closedown || loading || ident ? '' : available ? `${e(p.block)} · ${e(p.episode || labels[p.kind])}` :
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
      const eligible = next?.id && (next.kind === 'live' || scheduleEligible(next, t));
      if (transition && t < transition.end && eligible && next.start === transition.upcoming.start) return;
      if (JSON.stringify([next?.id, next?.start, next?.kind, Boolean(eligible)]) === key) return;
      // A throttled tab may wake after a scheduled ident. A direct handover can
      // also occur where the next full programme left no room for an ident.
      if ((available || p?.kind === 'intermission') && eligible && next.start !== p.start) {
        tune(number, false, {
          id: null, kind: 'ident', title: 'Station ident', block: next.block,
          start: t, end: Math.min(t + 4000, next.end), upcoming: next
        });
      } else tune(number);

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
      const upcoming = p.channels[n].find(row => row.start > now && row.kind !== 'ident');
      const progress = on && Number.isFinite(on.end) ?
        `<progress max="${on.end - on.start}" value="${now - on.start}" aria-label="Current programme progress"></progress>` : '';
      return `<article class="panel"><h2 class="broadcast-station" aria-label="${e(n + ' · ' + c.channel.name)}">
        ${channelLogo(n)}<span class="broadcast-station-number" aria-hidden="true">${e(n)}</span></h2>
        <div class="broadcast-on-now"><p><b>On Now</b> ${e(on?.title || 'Intermission')} · ${e(on?.block || '')}
        ${on?.kind === 'live' ? ' · Confirmed live' : ''}</p>${progress}</div>
        <p><b>Up Next</b> ${e(on?.kind === 'off_air' ? 'Back at 06:00 UK time' : on?.kind === 'updating' ? 'Lineup pending' : upcoming?.title || 'Intermission')}</p>
        ${button('tune', 'Tune in', n)}</article>`;
    });
    const hasProgrammes = Object.values(p.channels).some(rows => rows.some(row => row.id && row.end > now));
    const setup = !hasProgrammes ? `<section class="panel"><h2>Fill your TV Guide</h2>
      <p>Import your subscriptions in Sources, then tap Refresh to build the guide from playable uploads.</p>
      <div class="toolbar"><button data-act="go" data-id="Sources">Sources</button></div></section>` : '';
    const rows = p.channels[channel].filter(row => row.kind !== 'ident' && row.end > start && row.start < end);
    const timetable = rows.map(row => `<li><time>${time.format(row.start)}–${time.format(row.end)}</time>
      <strong>${e(row.title)}</strong> · ${e(row.block)}
      ${row.id ? ' · ' + e([labels[row.kind], row.episode].filter(Boolean).join(' · ')) : ''}
      ${row.id && row.start > now ? button('remind', state.reminders.some(r => r.n === channel && r.start === row.start) ?
        'Remove reminder' : 'Remind me', channel + ':' + row.start) : ''}</li>`).join('');
    return `<h1>TV Guide</h1>${state.dailyBuilt === UTV.civil(now) && state.dailyNotice ? `<p role="status">${e(state.dailyNotice)} ${button('retrySports', 'Retry sports update')}</p>` : ''}${setup}<div class="broadcast-grid broadcast-channel-list">${lines.join('')}</div>
      <h2>Seven-day guide</h2><div class="toolbar"><select aria-label="Channel" data-field="channel">${guideChannels(channel)}</select>
      <select aria-label="Day" data-field="day">${Array.from({ length: 7 }, (_, i) =>
        option(String(i), date.format(UTV.at(UTV.civil(now) + i * DAY, 0)), String(day))).join('')}</select>
      <span>UK time</span></div>
      <ol class="broadcast-guide">${timetable || '<li>No remaining slots for this day.</li>'}</ol>`;
  }

  function director() {
    const c = byNumber(channel);
    const pool = creatorPool(c);
    const blocks = c.week[directorDay];
    if (UTV.dailyChannel(channel)) {
      const today = UTV.civil(Date.now());
      const monday = today - UTV.days.indexOf(UTV.dow(today)) * DAY;
      const blocks = UTV.dailyBlocks(channel, monday + UTV.days.indexOf(directorDay) * DAY, pool);
      return `<h1>Programme Director</h1>
        <div class="toolbar"><select aria-label="Channel" data-field="channel">${guideChannels(channel)}</select>
        <select aria-label="Day" data-field="directorDay">${UTV.days.map(d => option(d, d, directorDay)).join('')}</select></div>
        <p>Overtime builds these windows from yesterday’s approved uploads and archive programmes. Flag lead stories and full AAA episodes in Programme Catalogue.</p>
        <ol class="broadcast-guide">${blocks.map(b =>
          `<li><time>${e(b.start)}–${e(b.end)}</time> ${e(b.name)}</li>`).join('')}</ol>`;
    }
    return `<h1>Programme Director</h1>
      <div class="toolbar"><select aria-label="Channel" data-field="channel">${guideChannels(channel)}</select>
      <select aria-label="Day" data-field="directorDay">${UTV.days.map(d => option(d, d, directorDay)).join('')}</select>
      ${button('reset', 'Reset this channel')}${button('export', 'Export programming')}
      <label>Import programming <input type="file" accept=".json" data-field="import"></label></div>
      <form id="broadcast-director">
      <label>Filler creator handles <input name="fillers" value="${e(c.rules.fillerHandles.join(', '))}"></label>
      ${blocks.map((b, i) => `<fieldset class="panel"><legend>${e(b.start + ' · ' + b.name)}</legend>
        <div class="broadcast-fields">
        ${input('Block name', 'name' + i, b.name)}${input('Start (HH:MM)', 'start' + i, b.start)}
        ${input('End (HH:MM)', 'end' + i, b.end)}${input('Priority', 'priority' + i, b.priority || 0, 'number')}
        ${input('Creator handles', 'handles' + i, b.handles.join(', '))}
        <label>Series <select name="series${i}">${option('', 'Any verified series', b.seriesKey || '')}
          ${state.series.filter(s => pool.some(h => UTV.H(h) === UTV.H(s.handle)))
            .map(s => option(s.key, s.title, b.seriesKey)).join('')}</select></label>
        <label><input type="checkbox" name="enabled${i}" ${b.enabled !== false ? 'checked' : ''}> Enabled</label>
        <label><input type="checkbox" name="protected${i}" ${b.protected ? 'checked' : ''}> Protected</label>
        <label><input type="checkbox" name="marathon${i}" ${b.marathon ?? /marathon/i.test(b.name) ? 'checked' : ''}> Series marathon</label>
        </div></fieldset>`).join('')}
      <button type="submit">Save timetable</button></form>
      <details><summary>Available creator handles</summary>${e(pool.join(', '))}</details>`;
  }

  function catalogueView() {
    const rows = catalogue.list().filter(row => !selectedCreator || UTV.H(row.handle) === UTV.H(selectedCreator))
      .sort((a, b) => Number(Boolean(a.approved)) - Number(Boolean(b.approved)) || Date.parse(b.published) - Date.parse(a.published));
    const reviewed = rows.filter(row => row.approved && UTV.eligible(row, Date.now()));
    const sourcePlaylists = state.playlists['channel:' + selectedCreator]?.items || [];
    const playlist = state.playlists[selectedPlaylist];
    const paging = Math.max(1, Math.ceil(rows.length / 25));
    reviewPage = Math.min(reviewPage, paging - 1);
    const editing = entry(selectedVideo);
    const aliases = editing && catalogue.list().filter(row => row.id !== editing.id &&
      UTV.H(row.handle) !== UTV.H(editing.handle) && normalizedTitle(row.title) === normalizedTitle(editing.title));

    return `<h1>Programme Catalogue</h1>
      <p>Open each video on YouTube and check the content, source and public availability before approving it.</p>
      <div class="toolbar"><select aria-label="Creator" data-field="selectedCreator">
      ${option('', 'All creators', selectedCreator)}${creators().map(c => option(c.handle, c.name, selectedCreator)).join('')}</select>
      ${button('scan', 'Sync creator')}${button('scanAll', 'Sync network')}${button('discover', 'Find official playlists')}</div>
      <div class="toolbar">${button('publishSports', 'Update today’s sports guide')}</div>
      <div class="toolbar"><label>Official playlist <select data-field="playlist">
      ${option('', 'Select playlist', selectedPlaylist)}${sourcePlaylists.map(p => option(p.id, p.title + ' · ' + p.count, selectedPlaylist)).join('')}</select></label>
      <label>Or playlist ID <input data-field="playlistId"></label>${button('readPlaylist', 'Load playlist / next page')}</div>
      <div class="toolbar"><label>YouTube video or event ID <input data-field="videoId" maxlength="11"></label>
      ${button('addVideo', 'Load video metadata')}</div>
      <p>${rows.length} candidates · ${reviewed.length} ready to schedule · ${state.quota.date === catalogue.quotaDay.format(Date.now()) ? state.quota.used : 0} / ${catalogue.limits.daily} catalogue units today</p>
      ${playlist && playlist.handle === selectedCreator ? `<details class="panel" open><summary>${e(playlist.title)} · ${playlist.items.length} official positions${playlist.next ? ' · more pages available' : ''}</summary>
      <ol>${playlist.items.map(row => `<li value="${row.position + 1}"><a href="${path(row.id)}" target="_blank" rel="noopener">${e(state.videos[row.id]?.title || row.id)}</a></li>`).join('')}</ol>
      <form id="broadcast-series"><label>Series name <input name="title" required></label>
      <label>Season <input name="season" type="number" min="1" value="1" required></label>
      <label>Verified episode IDs in broadcast order <textarea name="ids" rows="4" required></textarea></label>
      <button type="submit">Save verified season</button></form></details>` : ''}
      ${state.series.length ? `<details class="panel"><summary>Verified series and catch-up</summary>
        ${state.series.map(s => `<h3>${e(s.title)} · ${Object.values(s.seasons).flat().length} episodes</h3>
        <ol>${s.ids.filter(id => state.aired[id] && UTV.eligible(entry(id), Date.now())).map(id =>
          `<li>${button('ondemand', state.videos[id].title, id)}</li>`).join('')}</ol>`).join('')}</details>` : ''}
      ${editing ? `<form id="broadcast-review" class="panel"><h2>${e(editing.title)}</h2>
        <p><a href="${path(editing.id)}" target="_blank" rel="noopener">Review on YouTube ↗</a></p>
        <label>Classification <select name="kind">${ProgrammeCatalogue.kinds.map(k => option(k, labels[k], editing.kind)).join('')}</select></label>
        ${input('Duplicate identity (same programme across uploads)', 'identity', editing.identity || editing.title)}
        ${aliases.length ? '<p>Matching titles from other creators: ' + e(aliases.map(row => '@' + row.handle).join(', ')) + '</p>' : ''}
        ${input('Spoiler embargo episode ID', 'afterEpisode', editing.afterEpisode || '')}
        ${input('Football match date (for highlights or analysis)', 'footballMatchDate', editing.footballMatchDate || '', 'date')}
        <p>Use the verified match date in UK time. Overtime’s daily cutoff uses the upload date.</p>
        <label><input name="sportsFlagship" type="checkbox" ${editing.sportsFlagship ? 'checked' : ''}> Flagship sports highlights (Sports 1)</label>
        ${UTV.H(editing.handle) === 'wwe' ? `<label><input name="aaaReplay" type="checkbox" ${editing.aaaReplay ? 'checked' : ''}> Full AAA episode (Sports 2 weekly replay)</label>` : ''}
        ${input('Live priority (0–100)', 'priority', editing.priority || 0, 'number')}
        <label><input name="approved" type="checkbox" ${editing.approved ? 'checked' : ''}> Individually reviewed and suitable for broadcast</label>
        <button type="submit">Save review</button></form>` : ''}
      <div class="toolbar">${button('reviewPage', 'Previous', '-1')} Page ${reviewPage + 1} of ${paging} ${button('reviewPage', 'Next', '1')}</div>
      <ul class="broadcast-guide">${rows.slice(reviewPage * 25, reviewPage * 25 + 25).map(row =>
        `<li>${e(row.title)} · @${e(row.handle)} · ${e(labels[row.kind])} · ${row.approved ? 'Reviewed' : 'Pending review'}
        ${fresh(row) ? '' : ' · Metadata expired'} ${button('review', 'Review', row.id)}
        ${UTV.eligible(row, Date.now()) && (!state.series.some(s => s.ids.includes(row.id)) || state.aired[row.id]) ?
          button('ondemand', 'Play', row.id) : ''}</li>`).join('')}</ul>
      <p role="status">${e(result)}</p>`;
  }

  function fixtures(t) {
    return creators().map((c, i) => ({ id: 'TEST' + String(i).padStart(7, '0'), handle: c.handle,
      title: 'Fictional test programme · ' + c.name, checked: t, published: new Date(t - DAY).toISOString(),
      duration: 20 * 60 + i, approved: true, public: true, embeddable: true, gb: true, ageRestricted: false,
      state: 'none', kind: creatorPool(byNumber('103')).includes(c.handle) ? 'archive' : 'full', synthetic: true }));
  }

  function simulate() {
    const t = Date.now();
    const rows = simulationFixture ? fixtures(t) : scheduledVideos();
    const start = UTV.at(UTV.civil(t), 0);
    const events = simulationFixture ? rows.slice(0, 3).map((r, i) => ({
      ...r, kind: 'live', state: 'live', actualStart: t - 1000, priority: 3 - i
    })) : rows;
    const series = simulationFixture ? [] : state.series;
    const cursors = Object.fromEntries(series.map(s => {
      const next = s.ids.findIndex(id => !finished(id, t));
      return [s.key, next < 0 ? s.ids.length : next];
    }));
    const plan = UTV.plan(master, rows, series, start, t, [], { history: app.history(), cursors, dailySports: true, subscriptionMode: true, idents: true });
    const byTime = Object.values(plan.channels).flat().filter(row => row.id).sort((a, b) => a.start - b.start);
    const invalid = series.filter(s => {
      let expected = cursors[s.key];
      return byTime.some(row => {
        const index = s.ids.indexOf(row.id);
        if (index < 0) return false;
        if (row.catchup) return index >= expected;
        return index !== expected++;
      });
    });
    simulation = { ...plan, seriesErrors: invalid.map(s => s.title), events: liveEvents(t, events) };
  }

  function simulator() {
    const p = simulation;
    const rows = p ? (simulationChannel === 'all' ? Object.values(p.channels).flat() : p.channels[simulationChannel]) : [];
    const audit = p && UTV.audit(p);
    const scheduled = rows.filter(r => r.id);
    const gaps = rows.filter(r => !r.id);
    const hours = list => (list.reduce((sum, r) => sum + r.end - r.start, 0) / 3600000).toFixed(1);
    return `<h1>Schedule Simulator</h1>
      <div class="toolbar"><select aria-label="Simulation channel" data-field="simulationChannel">
      ${option('all', 'Entire network', simulationChannel)}${guideChannels(simulationChannel)}</select>
      <label><input type="checkbox" data-field="simulationFixture" ${simulationFixture ? 'checked' : ''}> Fictional test programmes</label>
      ${button('simulate', 'Run seven-day simulation')}</div>
      <p>Estimated first network sync: up to ${catalogue.estimate(creators())} Data API units. Preview uses cached data and costs zero units.</p>
      ${p ? `<p>${scheduled.length} programmes · ${hours(scheduled)} hours of content ·
        ${scheduled.length - new Set(scheduled.map(x => x.identity)).size} repeated airings ·
        ${gaps.length} intermissions · ${hours(gaps)} hours of content shortages</p>
        <p>${audit.errors.length ? e(audit.errors.join(' · ')) : 'No timetable gaps, overlaps or simultaneous duplicates.'}</p>
        <p>${p.seriesErrors.length ? 'Series-order errors: ' + e(p.seriesErrors.join(', ')) : 'No series-order violations.'}</p>
        <p>Verified series progress: ${e(Object.entries(p.seriesCursors).map(([key,n]) => (state.series.find(s => s.key === key)?.title || key) + ' ' + n).join(' · ') || 'No verified series staged')}</p>
        <p>Live allocation: ${e(Object.entries(p.events).map(([n, v]) => n + ' · ' + v.title).join(' / ') || 'No confirmed eligible live events')}</p>
        ${Object.entries(p.channels).filter(([n]) => simulationChannel === 'all' || simulationChannel === n)
          .map(([n, list]) => `<details class="panel"><summary>${e(n + ' · ' + byNumber(n).channel.name)}</summary>
          <ol class="broadcast-guide">${list.map(r => `<li>${e(date.format(r.start))} ${time.format(r.start)}–${time.format(r.end)} · ${e(r.block)} · ${e(r.title)} ${e(r.episode || '')}</li>`).join('')}</ol></details>`).join('')}` : ''}`;
  }

  function render(page) {
    if (!master) return '<p role="status">' + (error ? e(error) : 'Loading TV Guide…') + '</p>';
    return ({ 'TV Guide': guide, 'Programme Director': director, 'Programme Catalogue': catalogueView,
      'Schedule Simulator': simulator })[page]();
  }

  const split = text => text.split(/[\s,]+/).filter(Boolean);
  function submit(event) {
    const form = event.target;
    if (!['broadcast-director', 'broadcast-review', 'broadcast-series'].includes(form.id)) return;
    event.preventDefault();
    try {
      const data = new FormData(form);
      if (form.id === 'broadcast-director') {
        const draft = structuredClone(master);
        const c = draft.channels.find(c => room(c) === channel);
        c.rules.fillerHandles = split(data.get('fillers'));
        c.week[directorDay].forEach((b, i) => Object.assign(b, {
          name: data.get('name' + i).trim(), start: data.get('start' + i).trim(),
          end: data.get('end' + i).trim(), priority: Number(data.get('priority' + i)),
          handles: split(data.get('handles' + i)), seriesKey: data.get('series' + i),
          enabled: data.has('enabled' + i), protected: data.has('protected' + i), marathon: data.has('marathon' + i)
        }));
        configure(draft);
      } else if (form.id === 'broadcast-review') {
        const row = entry(selectedVideo);
        const afterEpisode = data.get('afterEpisode').trim();
        const priority = Number(data.get('priority'));
        if (afterEpisode && !state.series.some(s => s.ids.includes(afterEpisode))) throw Error('Choose an episode from a verified series.');
        if (!Number.isInteger(priority) || priority < 0 || priority > 100) throw Error('Live priority must be an integer from 0 to 100.');
        const kind = data.get('kind');
        if (data.has('approved') && (!fresh(row) || !row.public || !row.embeddable || !row.gb ||
          row.ageRestricted || kind === 'unavailable')) throw Error('Refresh metadata and check public, age and UK playback eligibility.');
        const identity = normalizedTitle(data.get('identity'));
        if (state.series.some(s => s.ids.includes(row.id)) && kind !== 'full' && kind !== 'archive') {
          throw Error('A verified series entry must remain classified as a full episode or archive.');
        }
        const footballMatchDate = data.get('footballMatchDate');
        if (footballMatchDate && !['highlight', 'analysis'].includes(kind)) throw Error('Set a football match date for highlights or analysis.');
        if (footballMatchDate && footballMatchDate > new Intl.DateTimeFormat('sv-SE', {
          timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'
        }).format(Date.now())) throw Error('Enter the date of a match that has already taken place.');
        const sportsFlagship = data.has('sportsFlagship');
        const aaaReplay = data.has('aaaReplay');
        if (sportsFlagship && (kind !== 'highlight' || !sportsHandles().some(h => UTV.H(h) === UTV.H(row.handle)))) {
          throw Error('Flagship sports coverage requires highlights from an Overtime source.');
        }
        if (aaaReplay && (kind !== 'full' || UTV.H(row.handle) !== 'wwe')) throw Error('AAA replay requires a full WWE episode.');
        state.review[row.id] = { sportsFlagship, aaaReplay, footballMatchDate, approved: data.has('approved'), kind, identity: identity || row.id,
          priority, afterEpisode };
        selectedVideo = '';
        schedule(true);
      } else {
        const playlist = state.playlists[selectedPlaylist];
        const ids = split(data.get('ids'));
        const title = data.get('title').trim(), season = Number(data.get('season'));
        if (!title || !Number.isInteger(season) || season < 1 || !ids.length ||
          new Set(ids).size !== ids.length || !ids.every(id => {
            const row = entry(id);
            return playlist.items.some(item => item.id === id) && UTV.eligible(row, Date.now()) &&
              ['full', 'archive'].includes(row.kind) && UTV.H(row.handle) === UTV.H(selectedCreator);
          })) throw Error('Enter distinct, individually approved full episodes from this official playlist in verified order.');
        const key = UTV.H(selectedCreator) + ':' + title.toLowerCase();
        const old = state.series.find(s => s.key === key);
        const seasons = { ...old?.seasons, [season]: ids };
        const all = Object.keys(seasons).sort((a, b) => a - b).flatMap(n => seasons[n]);
        if (new Set(all).size !== all.length || state.series.some(s => s.key !== key && s.ids.some(id => all.includes(id)))) {
          throw Error('Each episode must belong to a single verified series and season.');
        }
        if (old && old.ids.some((id, i) => state.aired[id] && all[i] !== id)) {
          throw Error('The order of already aired episodes is fixed. Add new episodes after them.');
        }
        const series = { key, handle: selectedCreator, title, seasons, ids: all, verified: true };
        state.series = [...state.series.filter(s => s.key !== key), series];
        schedule(true);
      }
      app.render();
      app.notice('Changes saved.');
    } catch (error) { app.notice(error.message); }
  }

  async function change(event) {
    const field = event.target.dataset.field;
    if (!field || !master) return;
    const v = event.target.value;
    try {
      switch (field) {
        case 'channel': channel = v; break;
        case 'day': day = Number(v); break;
        case 'directorDay': directorDay = v; break;
        case 'selectedCreator': selectedCreator = v; selectedPlaylist = ''; selectedVideo = ''; reviewPage = 0; break;
        case 'playlist': selectedPlaylist = v; break;
        case 'simulationChannel': simulationChannel = v; break;
        case 'simulationFixture': simulationFixture = event.target.checked; simulation = null; break;
        case 'tuner': tune(v); return;
        case 'import': {
          const file = event.target.files[0];
          if (!file) return;
          if (file.size > 2_000_000) throw Error('Configuration is too large.');
          configure(JSON.parse(await file.text()));
          break;
        }
        default: return;
      }
      app.render();
    } catch (error) { app.notice(error.message); }
  }

  async function click(event) {
    const control = event.target.closest('[data-broadcast]');
    if (!control) return;
    const { broadcast: task, value: id } = control.dataset;
    try {
      switch (task) {
        case 'retrySports': await updateSports(Date.now(), true); return;
        case 'publishSports':
          if (updating(Date.now())) throw Error('Wait for the upload check to finish before updating the guide.');
          publishSports(Date.now());
          app.notice('Today’s remaining sports schedule was updated from the reviewed catalogue.');
          break;
        case 'catalogue': app.go('Programme Catalogue'); return;
        case 'legacy': app.go('My Channels'); return;
        case 'tune': tune(id); return;
        case 'restart': tune(id, true); return;
        case 'adjacent': {
          const numbers = master.channels.map(room);
          tune(numbers[(numbers.indexOf(channel) + Number(id) + numbers.length) % numbers.length]);
          return;
        }
        case 'ondemand':
          if (UTV.eligible(entry(id), Date.now())) app.play({ id, title: entry(id).title,
            description: labels[entry(id).kind], offset: app.history()[id]?.time || 0 });
          return;
        case 'remind': {
          const [n, start] = id.split(':');
          const row = state.schedule.channels[n]?.find(p => p.start === +start);
          if (!row?.id || row.start <= Date.now()) return;
          const exists = state.reminders.some(r => r.n === n && r.start === row.start);
          state.reminders = state.reminders.filter(r => r.n !== n || r.start !== row.start);
          if (!exists) state.reminders.push({ n, start: row.start, id: row.id, title: row.title });
          persist();
          break;
        }
        case 'reset': {
          const draft = structuredClone(master);
          const i = draft.channels.findIndex(c => room(c) === channel);
          draft.channels[i] = structuredClone(base.channels.find(c => room(c) === channel));
          configure(draft);
          break;
        }
        case 'export': {
          const url = URL.createObjectURL(new Blob([JSON.stringify(master, null, 2)], { type: 'application/json' }));
          const link = document.createElement('a');
          link.href = url;
          link.download = 'ultimate-tv-programming.json';
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          return;
        }
        case 'review': selectedVideo = id; break;
        case 'reviewPage': reviewPage = Math.max(0, reviewPage + Number(id)); break;
        case 'scan':
          if (!selectedCreator) throw Error('Select a creator to sync.');
          await catalogue.scan(selectedCreator, true);
          result = 'Creator sync complete.';
          break;
        case 'scanAll': {
          if (catalogue.busy()) throw Error('A catalogue request is already running.');
          const errors = [];
          for (const [i, c] of creators().entries()) {
            app.notice('Syncing ' + (i + 1) + ' / 75 · ' + c.name);
            try { await catalogue.scan(c.handle); }
            catch (error) {
              if (/quota|key|rate limit|permission/i.test(error.message)) throw error;
              errors.push(c.name);
            }
          }
          state.autoDiscovery = true;
          persist();
          result = errors.length ? 'Could not sync: ' + errors.join(', ') : 'Network sync complete.';
          break;
        }
        case 'addVideo': {
          if (!selectedCreator) throw Error('Select the creator who published this video.');
          const id = value('videoId');
          await catalogue.addVideo(selectedCreator, id);
          selectedVideo = id;
          break;
        }
        case 'discover':
          if (!selectedCreator) throw Error('Select a creator to find playlists.');
          await catalogue.discover(selectedCreator);
          break;
        case 'readPlaylist':
          if (!selectedCreator) throw Error('Select a creator to load a playlist.');
          selectedPlaylist = value('playlistId') || selectedPlaylist;
          await catalogue.readPlaylist(selectedCreator, selectedPlaylist);
          break;
        case 'simulate': simulate(); break;
        default: return;
      }
      app.render();
      if (task === 'review' || task === 'addVideo') document.getElementById('broadcast-review')?.scrollIntoView({ block: 'start' });
    } catch (error) { app.notice(error.message); }
  }

  function tick() {
    if (!master) return;
    const t = Date.now();
    schedule(false, t);
    if (state.dailyBuilt !== UTV.civil(t) && updatingDay === null) {
      updateSports(t).catch(error => app.notice(error.message));
    }
    const due = state.reminders.filter(r => r.start <= t);
    if (due.length) {
      state.reminders = state.reminders.filter(r => r.start > t);
      persist();
      const text = due.filter(r => t - r.start < 15 * 60000 && current(r.n, t)?.id === r.id)
        .map(r => 'Now starting on ' + byNumber(r.n).channel.name + ' · ' + r.title).join(' / ');
      if (text) app.notice(text);
    }
    if (t - lastNow >= 60000 && !document.hidden) {
      lastNow = t;
      if (app.page() === 'TV Guide' && !joined) app.render();
      if (!app.connected() || updatingDay !== null) return;
      const pending = catalogue.list().filter(v => v.approved && v.kind === 'premiere' && v.state !== 'none').map(v => v.id);
      catalogue.refreshReviewed(true).then(() => catalogue.refreshReviewed()).then(async () => {
        if (pending.some(id => UTV.eligible(entry(id), Date.now()))) schedule(true);

        if (!state.autoDiscovery || t - lastDiscovery < 15 * 60000) return;
        lastDiscovery = t;
        const stale = creators().filter(c => t - (state.sources[c.handle]?.scanned || 0) >= DAY).slice(0, 2);
        for (const c of stale) await catalogue.scan(c.handle);
      }).catch(error => {
        if (app.page() === 'Programme Catalogue') app.notice(error.message);
      });
    }
    if (!document.getElementById('broadcast-player')) joined = false;
    // Catch-up availability follows the broadcast clock, without relying on personal watch history.
    for (const rows of Object.values(state.schedule?.channels || {})) {
      for (const p of rows) {
        if (p.start > t) break;
        if (p.id && p.end <= t && !state.aired[p.id] && !p.interrupted && !p.catchup && scheduleEligible(p, t)) {
          state.aired[p.id] = true;
          persist();
        }
      }
    }
  }

  function importCached(refreshGuide = false) {
    if (!master || !app.cachedVideos) return 0;
    const added = catalogue.importCached(app.cachedVideos(), new Set(creators().map(c => UTV.H(c.handle))));
    if (added && refreshGuide && !updating(Date.now())) publishSports(Date.now());
    return added;
  }

  async function init(bridge) {
    app = bridge;
    catalogue = ProgrammeCatalogue.connect(state, persist, app.request, app.duration, app.connected);
    document.addEventListener('click', click);
    document.addEventListener('change', change);
    document.addEventListener('submit', submit);
    try {
      const response = await fetch('./master-programming.json');
      if (!response.ok) throw Error('Could not load master programming.');
      base = await response.json();
      UTV.validate(base);
      master = base;
      if (state.config) {
        try { validate(state.config); master = state.config; }
        catch (error) { app.notice('Using the master timetable. Saved edits could not be loaded. ' + error.message); }
      }
      importCached();
      schedule();
      tick();
      setInterval(tick, 15000);
    } catch (err) { error = err.message; }
    if (app.page() === 'TV Guide' || app.page().startsWith('Programme ') || app.page() === 'Schedule Simulator') app.render();
  }
  function library(saved, history, known) {
    if (!catalogue) return '';
    const rows = catalogue.list().filter(row => !known.has(row.id) &&
      (saved.includes(row.id) || history[row.id]?.time) && UTV.eligible(row, Date.now()));
    if (!rows.length) return '';
    return '<h2>Reviewed broadcast programmes</h2><ul class="broadcast-guide">' +
      rows.map(row => '<li>' + button('ondemand', row.title, row.id) + '</li>').join('') + '</ul>';
  }
  return { init, render, library, importCached };
})();
