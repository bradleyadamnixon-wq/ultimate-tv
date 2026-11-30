const ScheduleAudit = (() => {
  const time = typeof UTV === 'undefined' ? require('./broadcast-engine.js') : UTV;
  const DAY = 86400000;
  const timezone = 'Europe/London';
  const iso = n => Number.isFinite(n) ? new Date(n).toISOString() : null;
  const civilDate = n => iso(n).slice(0, 10);
  const hours = n => +(n / 3600).toFixed(3);
  const length = (a, b) => Math.max(0, (b - a) / 1000);
  const key = (id, station, target, parent = '') => [station, id, target, parent || ''].join('|');
  const observationKey = row => [row.channel, row.start, row.id].join('|');
  const labels = {
    fulfilled: 'Fulfilled as commissioned', delayed: 'Fulfilled with a delayed start',
    partial: 'Partially populated block', alternative_episode: 'Fulfilled using an eligible alternative episode', replaced: 'Replaced with alternative programming',
    no_eligible_content: 'No eligible content available', inactive: 'Seasonally inactive', deferred: 'Deferred',
    skipped: 'Skipped', not_generated: 'Not yet generated'
  };
  const hoursBetween = (rows, from, to, match) => rows.filter(match).reduce((sum, row) =>
    sum + length(Math.max(from, row.start), Math.min(to, row.end)), 0);

  function reservationRows(register, civil, station) {
    return register.rollingWeeklySchedule.entries.filter(row => row.channel === station && row.day === time.dow(civil));
  }

  function candidateDiagnostics(catalogue, id, cutoff, matches) {
    const counts = { matched: 0, eligible: 0, midnightLock: 0, regional: 0, embedding: 0, missingRuntime: 0,
      unsuitable: 0, unverified: 0 };
    for (const row of catalogue) {
      if (!row.matches?.includes(id)) continue;
      counts.matched++;
      // Rejection categories can overlap.
      if (Date.parse(row.publishedAt) >= cutoff) counts.midnightLock++;
      if (row.uk === false) counts.regional++;
      if (row.embeddable === false) counts.embedding++;
      if (!(row.duration > 0)) counts.missingRuntime++;
      if (row.ageAppropriate === false || row.flags?.some(flag => ['short', 'suspected-short', 'promotion'].includes(flag))) counts.unsuitable++;
      if (matches(row)) counts.eligible++;
      else if (!(row.reviewed || row.clearance === 'programme-rule') || row.public !== true) counts.unverified++;
    }
    return counts;
  }

  function selection(row) {
    if (!row.id) return { ident: 'Four-second station transition', intermission: 'Insufficient suitable content in this window',
      off_air: 'Station hours' }[row.kind] || row.kind;
    if (row.rerunOf) return 'Completed block replayed in original order';
    if (row.catchup || row.kind === 'repeat') return 'Scheduled catch-up repeat';
    if (row.kind === 'archive_repeat') return 'Previously aired archive fitted the gap';
    if (row.progression) return 'Next eligible sequential episode';
    if (row.kind === 'marathon') return 'Eligible marathon fitted an approved window';
    if (row.kind === 'archive' && !row.reservation) return 'Eligible archive fitted the gap';
    if (row.reservation) return 'Eligible edition matched the commissioned programme';
    return 'Eligible programme selected for available airtime';
  }

  function build({ civil, plan, register, network, catalogue, eligible, engine, preparedAt, discovery, creatorDiscovery, growth, opening }) {
    const day = civilDate(civil), cutoff = time.at(civil, 0), end = time.at(civil + DAY, 0);
    const videos = new Map(catalogue.map(row => [row.id, row]));
    const hits = new Map(), unavailable = new Map(), deferred = new Map();
    const stations = register.channels.map(({ number, name }) => {
      const open = opening(network, number, civil);
      const rows = (plan?.channels[number] || []).filter(row => row.kind === 'off_air' ?
        row.end > cutoff && row.start < end : row.broadcastDate === day);
      for (const row of rows) {
        if (!row.id) continue;
        const res = row.reservation;
        if (!res) continue;
        const ids = [key(res.id, number, res.target)];
        if (res.id !== row.programmeId) ids.push(key(row.programmeId, number, row.target, res.id));
        for (const id of ids) {
          if (!hits.has(id)) hits.set(id, []);
          hits.get(id).push(row);
        }
      }
      for (const row of plan?.unavailable || []) {
        if (row.channel !== number || row.broadcastDate !== day) continue;
        unavailable.set(key(row.id, number, row.target, row.parent), row.reason);
      }
      for (const row of plan?.deferred || []) {
        if (row.channel === number && row.broadcastDate === day) deferred.set(row.id + '|' + number, row.reason);
      }
      const expected = reservationRows(register, civil, number);
      const parents = expected.filter(row => !row.parentBlock).sort((a, b) => a.targetTime.localeCompare(b.targetTime));
      let commissionedSeconds = 0, inferredWindows = 0;
      for (const [i, item] of parents.entries()) {
        const start = time.at(civil, time.min(item.targetTime));
        const targetEnd = item.targetEnd || parents[i + 1]?.targetTime || '24:00';
        if (!item.targetEnd) inferredWindows++;
        const next = parents[i + 1] ? time.at(civil, time.min(parents[i + 1].targetTime)) : end;
        commissionedSeconds += length(Math.max(start, open), Math.min(next,
          time.at(civil, time.min(targetEnd === '00:00' ? '24:00' : targetEnd))));
      }
      const reservations = expected.map(item => {
        const target = time.at(civil, time.min(item.targetTime));
        const k = key(item.id, number, target, item.parentBlock);
        // Older persisted plans have no explicit reservation link.
        const aired = hits.get(k) || rows.filter(row => row.id && !row.reservation && row.programmeId === item.id &&
          row.target === target && (item.kind === 'repeat' ? row.catchup : !row.catchup));
        const reject = unavailable.get(k) || deferred.get(item.id + '|' + number);
        const replacement = rows.find(row => row.id && row.start === target && !row.reservation && !aired.includes(row));
        let outcome, reason;
        if (!plan) { outcome = 'not_generated'; reason = 'No generation was recorded for this date.'; }
        else if (aired.length) {
          const block = network.blocks.has(item.id) && item.kind !== 'repeat' && item.targetEnd;
          const windowEnd = block ? time.at(civil, time.min(item.targetEnd === '00:00' ? '24:00' : item.targetEnd)) : null;
          const seconds = aired.reduce((sum, row) => sum + length(row.start, row.end), 0);
          const insufficient = windowEnd && seconds < length(target, windowEnd) * 0.8;
          outcome = insufficient ? 'partial' : aired[0].start > target ? 'delayed' : 'fulfilled';
          reason = insufficient ? 'Matching content covered under 80% of the commissioned block window.' :
            outcome === 'delayed' ? 'Rolling schedule or station transition shifted the start.' : 'A matching edition was scheduled.';
        } else if (deferred.has(item.id + '|' + number)) { outcome = 'deferred'; reason = reject; }
        else if (/seasonal or special|conditional event/i.test(reject || '')) { outcome = 'inactive'; reason = reject; }
        else if (replacement) { outcome = 'replaced'; reason = reject || 'Other programming occupied this time.'; }
        else if (unavailable.has(k)) { outcome = 'no_eligible_content'; reason = reject || 'No eligible edition was recorded for the nested slot.'; }
        else { outcome = 'skipped'; reason = 'No linked scheduling decision was recorded.'; }
        return {
          programmeId: item.id, programmeName: item.name || network.definitions.get(item.id)?.name || item.id,
          parentBlockId: item.parentBlock || null, targetStart: iso(target), targetEndLocal: item.targetEnd || null,
          kind: item.kind || null, conditional: Boolean(item.conditional), outcome, outcomeLabel: labels[outcome], reason,
          generatedStart: iso(aired[0]?.start), generatedEnd: iso(aired.at(-1)?.end),
          delaySeconds: aired.length ? Math.round((aired[0].start - target) / 1000) : null,
          decisionRejections: plan?.decisions?.[k] || null, videoIds: aired.map(row => row.id), replacementProgrammeId: outcome === 'replaced' ? replacement.programmeId : null,
          candidates: plan ? candidateDiagnostics(catalogue, item.id, cutoff,
            row => eligible(row, cutoff) && row.matches.includes(item.id)) : null
        };
      });
      const base = reservations.filter(row => !row.parentBlockId);
      const fulfilled = base.filter(row => ['fulfilled', 'delayed', 'alternative_episode'].includes(row.outcome));
      const inactive = base.filter(row => row.outcome === 'inactive').length;
      const delays = fulfilled.map(row => row.delaySeconds || 0);
      const quota = kind => hoursBetween(rows, cutoff, end, row => row.kind === kind);
      const programmingSeconds = hoursBetween(rows, -Infinity, Infinity, row => Boolean(row.id));
      const operatingProgrammingSeconds = hoursBetween(rows, open, end, row => Boolean(row.id));
      const starts = rows.filter(row => row.id);
      const unique = new Set(starts.map(row => row.id));
      const catalogueSize = catalogue.filter(row => row.matches?.some(id => network.definitions.get(id)?.channel === number)).length;
      const timeline = rows.map(row => {
        const video = videos.get(row.id);
        const reservation = row.reservation;
        return {
          channel: number, channelName: name, broadcastDate: row.broadcastDate, entryKey: observationKey(row),
          approvedProgrammeId: row.programmeId || null, approvedProgrammeName: row.id ? row.title : null,
          parentBlockId: reservation?.id !== row.programmeId ? reservation?.id || null : null,
          actualVideoTitle: video?.title || null, videoId: row.id || null,
          youtubeUrl: row.id ? 'https://www.youtube.com/watch?v=' + encodeURIComponent(row.id) : null,
          sourceCreator: video?.handle ? { handle: video.handle, name: network.creators.get(video.handle.toLowerCase())?.name || null } : null,
          publishedAt: video?.publishedAt || null,
          contentAgeSeconds: Number.isFinite(Date.parse(video?.publishedAt)) ? length(Date.parse(video.publishedAt), row.start) : null,
          originalEventAt: video?.originalEventAt || null, originalBroadcastAt: video?.originalBroadcastAt ||
            (video?.sequence?.verified ? video.sequence.originalAt || null : null), runtimeSeconds: row.id ? length(row.start, row.end) : null,
          commissionedTargetStart: iso(reservation ? row.target : null), generatedStart: iso(row.start), generatedEnd: iso(row.end),
          observedStart: null, observedEnd: null, delaySeconds: reservation ? row.delaySeconds : null,
          classification: video?.kind || null, season: /^season-\d+$/.test(video?.sequence?.run || '') ? video.sequence.runOrder : video?.sequence?.season ?? null,
          episode: video?.sequence?.position ?? null, sequenceRun: video?.sequence?.run || null,
          status: row.kind, selectionRejections: row.diagnostics || null, selectionReason: selection(row), matchedProgrammeIds: video?.matches || [],
          ruleEvidence: video?.ruleEvidence || null, eligibility: row.id ? {
            result: video ? eligible(video, cutoff) ? 'verified_at_preparation' : 'metadata_no_longer_eligible' : 'metadata_unavailable',
            checkedAt: video?.verifiedAt || video?.checkedAt || null, embeddable: video?.embeddable ?? null, uk: video?.uk ?? null,
            public: video?.public ?? null, decision: video?.reviewed ? 'editorial_review' : video?.clearance || null
          } : null, playbackStatus: 'not_observed'
        };
      });
      return { channel: number, name, timeline, reservations, summary: {
        operatingHours: hours(length(open, end)), commissionedHours: hours(commissionedSeconds), inferredCommissionedWindows: inferredWindows,
        continuityWarnings: reservations.filter(row => row.decisionRejections?.requiredEpisodeOrder &&
          !['fulfilled', 'delayed', 'alternative_episode'].includes(row.outcome)).length,
        generatedProgrammingHours: plan ? hours(programmingSeconds) : null,
        programmingHoursWithinOperatingDay: plan ? hours(operatingProgrammingSeconds) : null,
        premiereHours: hours(quota('premiere')),
        repeatHours: hours(hoursBetween(rows, cutoff, end, row => /repeat|rerun/.test(row.kind))),
        archiveHours: hours(quota('archive')), marathonHours: hours(quota('marathon')),
        transitionHours: hours(quota('ident')), intermissionHours: hours(quota('intermission')), closedownHours: hours(quota('off_air')),
        commissionedReservations: base.length, fulfilled: fulfilled.length, partial: base.filter(row => row.outcome === 'partial').length, inactive,
        replacedOrUnfulfilled: base.length - fulfilled.length - inactive,
        averageDelaySeconds: delays.length ? Math.round(delays.reduce((a, b) => a + b, 0) / delays.length) : null,
        maximumDelaySeconds: delays.length ? Math.max(...delays) : null, uniqueVideos: unique.size,
        repeatAirings: starts.filter(row => /repeat|rerun/.test(row.kind)).length,
        repeatFrequency: starts.length ? +(1 - unique.size / starts.length).toFixed(3) : null, catalogueSize
      } };
    });
    return { broadcastDate: day, timezone, midnightLockCutoff: iso(cutoff), registerVersion: register.version,
      engineVersion: engine, scheduleRevision: plan?.version || null, preparationStatus: plan?.preparationStatus || 'provisional', lastSuccessfulPreparation: iso(preparedAt),
      lastSuccessfulDiscovery: discovery?.lastSuccess || null, discoveryError: discovery?.error || null,
      catalogueSize: catalogue.length, catalogueGrowth: growth ?? null, creatorDiscovery: creatorDiscovery || [],
      classification: { unmatched: catalogue.filter(row => !row.matches?.length).length,
        excluded: catalogue.filter(row => row.disposition === 'excluded').length,
        pendingReview: catalogue.filter(row => row.matches?.length && row.disposition !== 'excluded' &&
          !row.reviewed && row.clearance !== 'programme-rule').length },
      stations };
  }

  function catalogueExport({ plan, network, candidates, scheduled, engine, creatorDiscovery, discovery, eligible }) {
    const cutoff = time.at(plan.day, 0);
    const candidateById = new Map(candidates.map(row => [row.id, row]));
    const scheduledById = new Map(scheduled.map(row => [row.id, row]));
    const copyVideo = row => {
      const { id, title, handle, channelId, publishedAt, duration, kind, identity, matches, flags, reviewed,
        clearance, disposition, embeddable, uk, public: publicVideo, ageAppropriate, checkedAt, verifiedAt,
        approvedAt, admissionCutoff, manualBootstrap, sequence, originalEventAt, originalBroadcastAt, simulationTheme,
        marathonApproved, publicDescription } = row;
      return { id, title, handle, channelId, publishedAt, duration, kind, identity, matches, flags, reviewed,
        clearance, disposition, embeddable, uk, public: publicVideo, ageAppropriate, checkedAt, verifiedAt,
        approvedAt, admissionCutoff, manualBootstrap, sequence, originalEventAt, originalBroadcastAt, simulationTheme,
        marathonApproved, publicDescription };
    };
    for (const row of scheduled) if (!candidateById.has(row.id)) candidateById.set(row.id, row);
    const counts = { discoveredIds: candidateById.size,
      retainedMetadata: [...candidateById.values()].filter(row => row.disposition !== 'metadata_not_retained').length,
      clearedCatalogueEntries: [...candidateById.values()].filter(row => row.reviewed || row.clearance === 'programme-rule').length,
      schedulerInputs: scheduled.length, schedulerInputsEligibleAtCutoff: scheduled.filter(row => eligible(row, cutoff)).length };
    return {
      schema: 'ultimate-tv-audit-catalogue-v1', exportedAt: iso(Date.now()), broadcastDate: civilDate(plan.day),
      timezone, midnightLockCutoff: iso(cutoff), registerVersion: network.register.version,
      engineRevision: engine, scheduleRevision: plan.version, preparationTime: iso(plan.preparedAt),
      lastSuccessfulDiscovery: discovery?.lastSuccess || null, discoveryError: discovery?.error || null, counts,
      preparationStatus: plan.preparationStatus || 'provisional', sourceResults: discovery?.sourceResults || {}, creatorDiscovery,
      replay: { settings: plan.replaySettings, activeOccurrences: network.register.activeOccurrences || [],
        programmingFreshnessHours: network.register.programmingFreshnessHours || {},
        scheduledVideos: scheduled.map(copyVideo) },
      candidates: [...candidateById.values()].map(row => {
        const selectionRow = scheduledById.get(row.id);
        const reasons = [];
        if (row.disposition === 'metadata_not_retained') reasons.push('metadataNotRetained');
        if (Date.parse(row.publishedAt) >= cutoff) reasons.push('midnightLock');
        if (row.uk === false) reasons.push('regionalRestriction');
        if (row.embeddable === false) reasons.push('embeddingRestricted');
        if (row.public === false) reasons.push('notPublicRecordedUpload');
        if (row.ageAppropriate === false) reasons.push('ageRestriction');
        if (!(row.duration > 0) && row.disposition !== 'metadata_not_retained') reasons.push('missingRuntime');
        if (row.flags?.length) reasons.push(...row.flags);
        const eligibleAtCutoff = Boolean(selectionRow && eligible(selectionRow, cutoff));
        if (!selectionRow && !reasons.length) reasons.push('notClearedForScheduler');
        if (selectionRow && !eligibleAtCutoff && !reasons.length) reasons.push('verificationOrApprovalNotEffective');
        return { ...copyVideo(row), inSchedulerInput: Boolean(selectionRow), eligibleAtCutoff, eligibilityReasons: [...new Set(reasons)] };
      })
    };
  }

  function database() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('ultimate-tv-schedule-audit', 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('days')) request.result.createObjectStore('days', { keyPath: 'broadcastDate' });
        request.result.createObjectStore('preparation');
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
  }

  async function transaction(mode, operation, name = 'days') {
    const db = await database();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(name, mode);
        let result;
        operation(tx.objectStore(name), value => { result = value; });
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }

  const read = () => transaction('readonly', (store, collect) => {
    const request = store.getAll();
    request.onsuccess = () => collect(request.result);
  });

  function preparation(value) {
    return transaction(value === undefined ? 'readonly' : 'readwrite', (store, collect) => {
      const request = value === undefined ? store.get('active') : value === null ?
        store.delete('active') : store.put(value, 'active');
      request.onsuccess = () => collect(request.result);
    }, 'preparation');
  }

  function save(snapshot) {
    return change(snapshot.broadcastDate, record => {
      if (record.latest?.scheduleRevision === snapshot.scheduleRevision) return;
      if (!record.original) record.original = snapshot;
      else {
        const revisions = record.revisions ||= [];
        revisions.push(record.latest);
        if (revisions.length > 12) revisions.shift();
      }
      record.latest = snapshot;
    });
  }

  function change(broadcastDate, update) {
    return transaction('readwrite', store => {
      const request = store.get(broadcastDate);
      request.onsuccess = () => {
        const record = request.result || { broadcastDate, observations: {} };
        update(record);
        store.put(record);
      };
    });
  }

  function observe(row, status, stamp) {
    return change(row.broadcastDate, record => {
      const existing = record.observations[observationKey(row)] ||= {};
      if (status === 'playing') {
        existing.observedStart ||= iso(stamp);
        existing.playbackStatus = existing.observedEnd ? 'ended' : 'playing_observed';
      } else if (status === 'ended') {
        existing.observedEnd = iso(stamp);
        existing.playbackStatus = status;
      } else if (!existing.observedStart) existing.playbackStatus = status;
    });
  }

  function finalTimeline(record, station) {
    if (!record?.latest) return null;
    const editions = [...new Map([record.original, ...(record.revisions || []), record.latest].filter(Boolean)
      .map(snapshot => [snapshot.scheduleRevision, snapshot])).values()]
      .sort((a, b) => (a.lastSuccessfulPreparation || '').localeCompare(b.lastSuccessfulPreparation || ''));
    const timeline = [];
    for (const [i, snapshot] of editions.entries()) {
      const from = i ? Date.parse(snapshot.lastSuccessfulPreparation) : -Infinity;
      const until = i < editions.length - 1 ? Date.parse(editions[i + 1].lastSuccessfulPreparation) : Infinity;
      for (const row of snapshot.stations.find(row => row.channel === station)?.timeline || []) {
        const start = Date.parse(row.generatedStart);
        if (start < from || start >= until) continue;
        timeline.push({ ...row, ...record.observations?.[row.entryKey], scheduleRevision: snapshot.scheduleRevision });
      }
    }
    return timeline;
  }

  function report(records, dates, today, station, fallback) {
    const index = new Map(records.map(row => [row.broadcastDate, row]));
    return { schema: 'ultimate-tv-schedule-audit-v1', timezone, exportedAt: new Date().toISOString(),
      days: dates.map(day => {
        const record = index.get(day);
        const final = day < today;
        const provisional = day > today;
        const selected = record?.latest || fallback(day);
        const filter = snapshot => ({
          ...snapshot, stations: snapshot.stations.filter(row => !station || row.channel === station).map(row => ({
            ...row, timeline: row.timeline.map(entry => ({ ...entry, ...record?.observations?.[entry.entryKey] }))
          }))
        });
        return { ...filter(selected), timelineStatus: record?.latest ? final ? 'final_recorded_schedule' : 'current_generated_schedule' :
          provisional ? 'provisional' : day === today && selected.scheduleRevision ? 'current_generated_schedule' : 'not_recorded',
          finalRecordedTimeline: final && record?.latest ? filter(selected).stations.map(row => ({
            channel: row.channel, timeline: finalTimeline(record, row.channel)
          })) : null,
          originalSchedule: record?.original ? filter(record.original) : null,
          revisions: (record?.revisions || []).filter(value => value && value !== record.original &&
            value.scheduleRevision !== record.original?.scheduleRevision).map(filter) };
      }) };
  }

  const exportedTimeline = (day, station) =>
    day.finalRecordedTimeline?.find(row => row.channel === station.channel)?.timeline || station.timeline;

  function csv(report) {
    const columns = ['broadcastDate', 'timelineStatus', 'channel', 'channelName', 'recordType', 'programmeId', 'programmeName',
      'parentBlockId', 'videoTitle', 'videoId', 'youtubeUrl', 'creator', 'publishedAt', 'runtimeSeconds', 'targetStart', 'generatedStart',
      'generatedEnd', 'observedStart', 'observedEnd', 'delaySeconds', 'classification', 'status', 'reason', 'playbackStatus', 'eligibility'];
    const cell = value => {
      const raw = String(value ?? '');
      return '"' + (/^[=+@\-\t\r]/.test(raw) ? "'" : '') + raw.replace(/"/g, '""') + '"';
    };
    const lines = [columns.map(cell).join(',')];
    for (const day of report.days) for (const station of day.stations) {
      const prefix = [day.broadcastDate, day.timelineStatus, station.channel, station.name];
      for (const row of exportedTimeline(day, station)) lines.push([...prefix, 'timeline', row.approvedProgrammeId, row.approvedProgrammeName,
        row.parentBlockId, row.actualVideoTitle, row.videoId, row.youtubeUrl, row.sourceCreator?.handle, row.publishedAt, row.runtimeSeconds,
        row.commissionedTargetStart, row.generatedStart, row.generatedEnd, row.observedStart, row.observedEnd,
        row.delaySeconds, row.classification, row.status, row.selectionReason, row.playbackStatus, row.eligibility?.result].map(cell).join(','));
      for (const row of station.reservations) lines.push([...prefix, 'reservation', row.programmeId, row.programmeName,
        row.parentBlockId, '', '', '', '', '', '', row.targetStart, row.generatedStart, row.generatedEnd, '', '',
        row.delaySeconds, '', row.outcome, row.reason, '', ''].map(cell).join(','));
    }
    return '\uFEFF' + lines.join('\r\n');
  }

  function html(report) {
    const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit' });
    const hhmm = stamp => stamp ? clock.format(Date.parse(stamp)) : '—';
    return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
      <title>Ultimate TV schedule</title><style>body{font:16px system-ui;max-width:75rem;margin:auto;padding:1rem;background:#0b1220;color:#eff4ff}
      section{background:#142034;padding:.75rem;margin:1rem 0;border-radius:.5rem}table{border-collapse:collapse;width:100%}
      td,th{text-align:left;padding:.4rem;border-bottom:1px solid #425169}td:first-child{white-space:nowrap}</style><h1>Ultimate TV schedule</h1>
      <p>Europe/London · Exported ${escape(report.exportedAt)}</p>${report.days.map(day =>
        `<h2>${escape(day.broadcastDate)} · ${escape(day.timelineStatus.replaceAll('_', ' '))}</h2>${day.stations.map(station =>
          `<section><h3>${escape(station.channel)} · ${escape(station.name)}</h3>
          <table><thead><tr><th>UK time</th><th>Programme</th><th>Status</th></tr></thead><tbody>
          ${exportedTimeline(day, station).map(row => `<tr><td>${hhmm(row.generatedStart)}–${hhmm(row.generatedEnd)}</td>
             <td>${escape(row.approvedProgrammeName || row.selectionReason)}${row.actualVideoTitle ? '<br>' + escape(row.actualVideoTitle) : ''}</td>
             <td>${escape(row.status)}</td></tr>`).join('')}</tbody></table>
          <details><summary>Commissioned reservations</summary><ul>${station.reservations.map(row =>
            `<li>${hhmm(row.targetStart)} · ${escape(row.programmeName)} · ${escape(row.outcomeLabel)} · ${escape(row.reason)}</li>`
          ).join('')}</ul></details></section>`).join('')}`).join('')}</html>`;
  }

  return { build, read, save, observe, report, csv, html, civilDate, catalogueExport, preparation };
})();
if (typeof module !== 'undefined') module.exports = ScheduleAudit;
