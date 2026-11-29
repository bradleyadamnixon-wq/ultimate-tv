const Broadcast = (() => {
  const DAY = 86400000;
  const SCHEDULE_REVISION = 'approved-network-v018-1';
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
  const entry = id => byVideo?.get(id) || catalogue?.get(id);

  function persist() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); }
    catch { app.notice('Broadcast storage is full or unavailable. Recent changes may be lost on reload.'); }
  }

  function schedule(rebuild = false, t = Date.now()) {
    const today = UTV.civil(t);
    const saved = state.approvedSchedule;
    const version = SCHEDULE_REVISION + ':' + (networkData.release || networkData.sourceCompletedAt);
    if (!rebuild && saved?.day === today && saved.version === version) return saved;
    const visibleFrom = today - DAY;
    const firstDay = Math.min(visibleFrom, ApprovedNetwork.EPOCH);
    const cleared = networkData.videos.filter(v => v.reviewed === true);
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
      <p>Programmes appear as the network publishes verified, cleared videos. Unfilled slots show the station ident.</p>
      <div class="toolbar"><button data-act="go" data-id="Sources">Sources</button></div></section>` : '';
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

  let refreshing = false;
  async function discoverIncremental(t) {
    if (refreshing || t - lastDiscovery < 15 * 60000) return;
    lastDiscovery = t;
    const sources = [...network.creators.entries()];
    const index = state.approvedDiscoveryIndex || 0;
    const next = sources.slice(index, index + 3);
    const ids = new Map();
    refreshing = true;
    try {
      for (const [handle, creator] of next) {
        const playlistId = networkData.uploadsPlaylists[handle];
        if (!playlistId) continue;
        const response = await app.request('playlistItems', { playlistId, part: 'contentDetails', maxResults: 25 });
        for (const item of response.items || []) {
          const id = item.contentDetails?.videoId;
          const published = Date.parse(item.contentDetails?.videoPublishedAt);
          const watermark = Date.parse(networkData.researchThrough?.[handle]);
          if (UTV.valid(id) && !byVideo.has(id) && !state.approvedIntake?.[id] &&
              !(Number.isFinite(published) && published <= watermark)) ids.set(id, creator);
        }
      }
      const entries = [...ids.keys()];
      const intake = state.approvedIntake || {};
      for (let i = 0; i < entries.length; i += 50) {
        const response = await app.request('videos', { id: entries.slice(i, i + 50).join(','), part: 'snippet,status,contentDetails' });
        for (const item of response.items || []) {
          const creator = ids.get(item.id);
          if (!creator || item.snippet?.channelId !== creator.channelId) continue;
          const rows = ApprovedNetwork.candidates(network, { creators: [{ handle: creator.handle, channelId: creator.channelId,
            videos: [{ ...item.snippet, ...item.contentDetails, ...item.status, id: item.id }] }] });
          if (rows.length) intake[item.id] = { ...rows[0], foundAt: t };
        }
      }
      state.approvedIntake = Object.fromEntries(Object.entries(intake).filter(([, v]) => t - v.foundAt < 29 * DAY)
        .sort((a, b) => b[1].foundAt - a[1].foundAt).slice(0, 500));
      state.approvedDiscoveryIndex = (index + next.length) % sources.length;
      persist();
    } finally { refreshing = false; }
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
  return { init, render, library };
})();
