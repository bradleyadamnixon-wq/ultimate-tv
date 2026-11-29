const UTV = (() => {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    D = 86400000,
    H = (x) => String(x).toLowerCase(),
    valid = (x) => /^[A-Za-z0-9_-]{11}$/.test(x || "");
  const df = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = (t) =>
    Object.fromEntries(
      df
        .formatToParts(new Date(t))
        .filter((x) => x.type !== "literal")
        .map((x) => [x.type, +x.value]),
    );
  const civil = (t) => {
    let p = parts(t);
    return Date.UTC(p.year, p.month - 1, p.day);
  };
  const utc = (p) =>
    Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  function at(d, m) {
    let x = d + m * 60000;
    for (let k = 0; k <= 60; k++) {
      let y = x + k * 60000;
      for (const off of [3600000, 0]) {
        if (utc(parts(y - off)) === y) return y - off;
      }
    }
    throw Error("UK time conversion failed");
  }
  const dow = (d) => days[(new Date(d).getUTCDay() + 6) % 7];
  function min(s) {
    if (s === "24:00") return 1440;
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)) throw Error("Bad time " + s);
    let [h, m] = s.split(":").map(Number);
    return h * 60 + m;
  }
  const modes = new Set([
    "archive",
    "series_or_archive",
    "matchday_review",
    "recent_highlights",
    "mixed",
    "new_or_archive",
    "event_or_catchup",
    "clip_block",
    "full_episode_or_clips",
    "premiere_or_archive",
    "catchup",
  ]);
  function validate(m) {
    if (
      m?.schema !== "ultimate-tv-master-programming-draft-v1" ||
      m.timezone !== "Europe/London" ||
      m.channels?.length !== 8
    )
      throw Error("Not the eight-channel master file");
    let seen = new Set(),
      handles = new Set(),
      count = 0,
      shared = m.networkRules?.sharedPools?.find(
        (x) => x.id === "overtime",
      )?.handles;
    if (!Array.isArray(shared) || new Set(shared.map(H)).size !== 25)
      throw Error("Invalid sports pool");
    const sportsPool = m.networkRules.sharedPools.find(pool => pool.id === "overtime").handles
      .filter(handle => H(handle) !== "awaydaysfootball");
    for (const c of m.channels) {
      let n = c.channel.number;
      if (
        !["101", "102", "103", "201", "301", "401", "402", "501"].includes(n) ||
        seen.has(n)
      )
        throw Error("Invalid channel " + n);
      seen.add(n);
      for (const x of c.creators) {
        if (handles.has(H(x.handle))) throw Error("Duplicate creator");
        handles.add(H(x.handle));
      }
      let pool = new Set(
        (n.startsWith("10") ? shared : c.creators.map((x) => x.handle)).map(H),
      );
      if (!c.rules.fillerHandles.every((h) => pool.has(H(h))))
        throw Error("Invalid fillers");
      for (const d of days) {
        let prev = 0;
        for (const b of c.week[d]) {
          if (
            min(b.start) !== prev ||
            min(b.end) <= prev ||
            !b.name ||
            !modes.has(b.mode) ||
            !Array.isArray(b.handles) ||
            !b.handles.length ||
            b.handles.some((h) => !pool.has(H(h))) ||
            !Number.isInteger(b.minDurationSeconds) ||
            b.minDurationSeconds < 1 ||
            typeof b.protected !== "boolean"
          )
            throw Error("Invalid block " + n + " " + d + " " + b.name);
          prev = min(b.end);
          count++;
        }
        if (prev !== 1440) throw Error("Incomplete day " + d);
      }
    }
    if (handles.size !== 75 || shared.some((h) => !handles.has(H(h))))
      throw Error("Invalid creator count or pool");
    return { channels: seen.size, creators: handles.size, blocks: count };
  }
  function eligible(v, asof, subscriptionMode = false) {
    return (
      v &&
      valid(v.id) &&
      (v.approved === true || (subscriptionMode && v.approved !== false && v.subscription === true)) &&
      v.public === true &&
      v.embeddable === true &&
      v.gb === true &&
      v.ageRestricted === false &&
      v.state === "none" &&
      Number.isFinite(v.duration) &&
      v.duration > 0 &&
      Number.isFinite(v.checked) &&
      v.checked <= asof &&
      asof - v.checked < 30 * D &&
      Number.isFinite(Date.parse(v.published)) &&
      Date.parse(v.published) <= asof &&
      [
        "standalone",
        "full",
        "archive",
        "clip",
        "highlight",
        "analysis",
        "documentary",
        "recording",
        "premiere",
      ].includes(v.kind)
    );
  }
  const dailyChannel = number => number === "101" || number === "102";

  function dailyBlocks(number, date, handles) {
    const block = (start, end, name, mode = "daily_sports") =>
      ({ start, end, name, mode, handles, minDurationSeconds: 30, protected: mode === "aaa_replay" });
    const blocks = [
      block("00:00", "06:00", "Off Air", "off_air"),
      block("06:00", "17:00", number === "101" ? "Overtime Breakfast & Daytime" : "Overtime Extra"),
    ];
    if (number === "102" && dow(date) === "Mon") {
      blocks.push(block("17:00", "19:00", "AAA Lucha Libre", "aaa_replay"),
        block("19:00", "24:00", "Overtime Extra Evening"));
    } else {
      blocks.push(block("17:00", "24:00", number === "101" ? "Overtime Evening" : "Overtime Extra Evening"));
    }
    return blocks;
  }

  function sportsRank(video, number) {
    if (video.sportsFlagship) return number === "101" ? 100 : -100;
    const handle = H(video.handle);
    const domestic = ["skysportspremierleague", "skysportsfootball", "theefl", "itvsport"];
    if (number === "101") {
      if (domestic.includes(handle)) return video.kind === "highlight" ? 60 : 50;
      if (["nhl", "officialenglandcricket", "skysportscricket", "thehundred"].includes(handle)) return 40;
      return 10;
    }
    if (["espnuk", "espnnl", "uefa"].includes(handle)) return 60;
    return domestic.includes(handle) ? 10 : 40;
  }

  function plan(
    m,
    vs,
    series,
    start,
    asof = Date.now(),
    prior = [],
    options = {},
  ) {
    validate(m);
    const first = civil(start),
      finish = options.finish || at(first + 7 * D, 0),
      tasks = [],
      out = {},
      last = new Map(),
      dailyArchives = new Set(),
      lastSeries = new Map(),
      intervals = new Map(),
      byH = new Map(),
      member = new Map(),
      cursors = new Map();
    let canonical = new Set(),
      seenIds = new Set();
    for (const x of vs) {
      if (!eligible(x, asof, options.subscriptionMode) || seenIds.has(x.id)) continue;
      seenIds.add(x.id);
      let h = H(x.handle);
      if (!byH.has(h)) byH.set(h, []);
      byH.get(h).push(x);
    }
    for (const a of series) {
      if (!a.verified || !a.ids.length || canonical.has(a.key)) continue;
      canonical.add(a.key);
      cursors.set(a.key, options.cursors?.[a.key] || 0);
      const episodeLabels = new Map(Object.entries(a.seasons || {}).flatMap(([season, ids]) =>
        ids.map((id, i) => [id, `Season ${season}, episode ${i + 1}`])));
      a.ids.forEach((id, i) => member.set(id, {
        key: a.key, i, label: episodeLabels.get(id) || `Episode ${i + 1}`
      }));
    }
    const identity = (v) => v.identity || v.id;
    function record(p) {
      if (!p.id) return;
      for (const k of new Set([p.identity || p.id, p.id])) {
        if (p.kind === "archive" && dailyChannel(p.channel)) dailyArchives.add(p.channel + ":" + civil(p.start) + ":" + k);
        last.set(k, Math.max(last.get(k) || 0, p.start));
        if (!intervals.has(k)) intervals.set(k, []);
        intervals.get(k).push([p.start, p.end]);
      }
      let x = p.catchup ? null : member.get(p.id);
      if (x && !p.interrupted && cursors.get(x.key) >= x.i) {
        if (cursors.get(x.key) === x.i) cursors.set(x.key, x.i + 1);
        lastSeries.set(x.key, p.start);
      }
    }
    prior
      .slice()
      .sort((a, b) => a.start - b.start)
      .forEach(record);
    const sportsPool = m.networkRules.sharedPools.find(pool => pool.id === "overtime").handles
      .filter(handle => H(handle) !== "awaydaysfootball");
    for (const c of m.channels) {
      let n = c.channel.number;
      out[n] = [];
      for (let d = first; at(d, 0) < finish; d += D)
        for (const b of options.dailySports && dailyChannel(n) ? dailyBlocks(n, d, sportsPool) : c.week[dow(d)]) {
          let a = Math.max(options.starts?.[n] ?? start, at(d, min(b.start))),
            z = Math.min(finish, at(d, min(b.end)));
          if (a < z) tasks.push({ c, b, n, t: a, z });
        }
    }
    const flagship = m.channels.find(channel => channel.channel.number === "101");
    function choose(q, filler, sharedFallback = false, libraryFallback = false) {
      let { c, b, n, t, z } = q,
        items = [];
      if (b.enabled === false || b.mode === "off_air") return;
      const daily = b.mode === "daily_sports" || b.mode === "aaa_replay";
      if (daily && filler) return;
      const matchdayReview = b.mode === "matchday_review";
      if (matchdayReview && filler) return;
      const today = civil(t);
      const sundayFootball = n === "101" && dow(today) === "Sun" && !b.protected &&
        min(b.start) >= 540 && min(b.start) < 1380 && !b.seriesKey;
      const [saturday, friday] = [1, 2].map(days => new Date(today - days * D).toISOString().slice(0, 10));
      const reserved = !options.dailySports && flagship.week[dow(today)].find(block => block.mode === "matchday_review" &&
        block.enabled !== false && t < at(today, min(block.end)));
      const reservedHandles = new Set(reserved?.handles?.map(H));
      const handles = libraryFallback && !daily ? c.creators.map(creator => creator.handle) :
        filler ? c.rules.fillerHandles : sharedFallback
        ? m.networkRules.sharedPools.find(pool => pool.id === "overtime").handles : b.handles;
      const assigned = new Set(handles.map(H));
      const pool = sundayFootball && !filler
        ? m.networkRules.sharedPools.find(pool => pool.id === "overtime").handles.map(H) : assigned;
      for (const h of pool) {
        if (h === "jakeandamir" && !filler) continue;
        if (
          h === "transformers" &&
          !(n === "401" && min(b.start) >= 0 && min(b.end) <= 120)
        )
          continue;
        for (const v of byH.get(h) || []) {
          let k = identity(v),
            a = member.get(v.id),
            end = t + v.duration * 1000;
          if (
            end > z ||
            Date.parse(v.published) > t ||
            [
              ...(intervals.get(k) || []),
              ...(k === v.id ? [] : intervals.get(v.id) || []),
            ].some(([x, y]) => x < end && y > t)
          )
            continue;
          if (
            (n === "103" || (!filler && b.mode === "archive")) &&
            v.kind !== "archive"
          )
            continue;
          if (v.afterEpisode) {
            const dep = member.get(v.afterEpisode);
            if (!dep || dep.i >= cursors.get(dep.key) ||
              (intervals.get(v.afterEpisode) || []).some(([x, y]) => x <= t && y > t)) continue;
          }
          let repeat = false;
          if (daily) {
            const archived = v.kind === "archive";
            const previousDay = civil(Date.parse(v.published)) === today - D;
            const aaa = H(v.handle) === "wwe" && v.kind === "full" && v.aaaReplay;
            if (b.mode === "aaa_replay" ? !aaa && !archived : (aaa && dow(today) === "Mon")) continue;
            if (!archived && !previousDay) {
              if (!libraryFallback || b.mode === "aaa_replay" || civil(Date.parse(v.published)) >= today) continue;
              repeat = true;
            }
            if (n === "102" && v.sportsFlagship && !archived) continue;
          }
          const reviewContent = ["highlight", "analysis"].includes(v.kind) &&
            [saturday, friday].includes(v.footballMatchDate);
          if (matchdayReview ? !reviewContent : reviewContent && reservedHandles.has(h)) continue;
          const weekendPriority = sundayFootball && v.kind === "highlight"
            ? (v.footballMatchDate === saturday ? 2 : Number(v.footballMatchDate === friday)) : 0;
          if (!weekendPriority && !assigned.has(h)) continue;
          const previous = last.get(k);
          if (daily && v.kind === "archive" && dailyArchives.has(n + ":" + today + ":" + k)) continue;
          if ((!daily || v.kind !== "archive") && previous !== undefined && civil(previous) === today && b.mode !== "catchup" &&
              (!(weekendPriority || libraryFallback) || t - previous < 3 * 3600000)) continue;
          if (filler) {
            if (
              a ||
              h === "jetlagthegame" ||
              !["clip", "archive"].includes(v.kind) ||
              v.duration < (c.rules.fillerMinDurationSeconds || 30) ||
              v.duration >= (c.rules.fillerMaxDurationSecondsExclusive || 240)
            )
              continue;
          } else {
            if (
              v.duration < (libraryFallback ? 30 : weekendPriority ? Math.min(30, b.minDurationSeconds) : b.minDurationSeconds) ||
              (b.mode === "clip_block" &&
                !["clip", "highlight"].includes(v.kind))
            )
              continue;
            if (
              (h === "jetlagthegame" && !a) ||
              (h === "transformers" && !a && v.kind !== "clip")
            )
              continue;
            if (b.seriesKey && a?.key !== b.seriesKey) continue;
            const lastEpisode = a ? lastSeries.get(a.key) : undefined;
            if (lastEpisode !== undefined && lastEpisode !== null &&
                civil(lastEpisode) === civil(t) && b.mode !== "catchup" &&
                !(b.marathon ?? /marathon/i.test(b.name))) continue;
            if (
              v.kind === "premiere" &&
              (!["premiere_or_archive", "new_or_archive"].includes(b.mode) ||
                last.has(k))
            )
              continue;
            if (
              a &&
              (b.mode === "catchup"
                ? a.i >= cursors.get(a.key)
                : a.i !== cursors.get(a.key))
            )
              continue;
            if (b.mode === "catchup" && !last.has(k)) continue;
          }
          items.push({ v, k, a, l: last.get(k) || 0, end, weekendPriority, repeat });
        }
      }
      let recent = matchdayReview || [
        "recent_highlights",
        "event_or_catchup",
        "new_or_archive",
        "premiere_or_archive",
      ].includes(b.mode);
      items.sort(
        (a, b) =>
          (daily ? Number(a.repeat) - Number(b.repeat) || Number(a.v.kind === "archive") - Number(b.v.kind === "archive") ||
            sportsRank(b.v, n) - sportsRank(a.v, n) : 0) ||
          (matchdayReview ? Number(b.v.kind === "highlight") - Number(a.v.kind === "highlight") : 0) ||
          Number(Boolean(b.weekendPriority)) - Number(Boolean(a.weekendPriority)) ||
          Number(t - a.l < 7 * D) - Number(t - b.l < 7 * D) ||
          b.weekendPriority - a.weekendPriority ||
          Number(!a.a) - Number(!b.a) ||
          Number(Boolean(options.history?.[a.v.id])) -
            Number(Boolean(options.history?.[b.v.id])) ||
          (recent && a.l === 0 && b.l === 0
            ? Date.parse(b.v.published) - Date.parse(a.v.published)
            : a.l - b.l) ||
          a.v.id.localeCompare(b.v.id),
      );
      return items[0];
    }
    function selectProgramme(q) {
      let video = choose(q, false);
      if (!video && !q.b.protected && dailyChannel(q.n) && q.b.mode === "event_or_catchup") {
        video = choose(q, false, true);
      }
      if (!video && options.subscriptionMode && !q.b.protected) video = choose(q, false, false, true);
      return video ? { video, filler: false } : { video: choose(q, true), filler: true };
    }
    let count = 0;
    while (tasks.length) {
      tasks.sort(
        (a, b) =>
          a.t - b.t ||
          Number(b.b.protected) - Number(a.b.protected) ||
          (b.b.priority || 0) - (a.b.priority || 0) ||
          +a.n - +b.n,
      );
      const q = tasks.shift();
      let { video: v, filler: f } = selectProgramme(q);
      const previous = out[q.n].at(-1);
      const identEnd = q.t + 4000;
      const protectedStart = q.b.protected && q.t === at(civil(q.t), min(q.b.start));
      if (options.idents && previous?.id && previous.end === q.t &&
          v && v.end + 4000 <= q.z && !protectedStart) {
        const delayed = selectProgramme({ ...q, t: identEnd });
        if (delayed.video?.v.id === v.v.id) {
          out[q.n].push({
            id: null, title: "Station ident", kind: "ident", start: q.t, end: identEnd, block: q.b.name
          });
          q.t = identEnd;
          v = delayed.video;
          f = delayed.filler;
        }
      }
      let p = v
        ? {
            id: v.v.id,
            title: v.v.title,
            handle: v.v.handle,
            identity: v.k,
            start: q.t,
            end: v.end,
            block: q.b.name,
            kind: f ? "filler" : v.repeat ? "repeat" : v.v.kind,
            protected: q.b.protected,
            catchup: q.b.mode === "catchup",
            synthetic: !!v.v.synthetic,
            episode: v.a?.label || null,
          }
        : {
            id: null,
            title: q.b.mode === "off_air" ? "Off Air" : "Intermission",
            start: q.t,
            end: q.z,
            block: q.b.name,
            kind: q.b.mode === "off_air" ? "off_air" : "intermission",
            protected: q.b.protected,
          };
      out[q.n].push(p);
      record({ ...p, channel: q.n });
      if (p.end < q.z) {
        q.t = p.end;
        tasks.push(q);
      }
      if (++count > 50000)
        throw Error("Too many short clips; reduce catalogue size");
    }
    return {
      start,
      finish,
      created: asof,
      channels: out,
      seriesCursors: Object.fromEntries(cursors),
    };
  }
  function current(p, n, t) {
    return p?.channels?.[n]?.find((x) => x.start <= t && t < x.end);
  }
  function audit(p) {
    let errors = [],
      total = 0,
      filled = 0,
      by = new Map();
    for (const [n, rows] of Object.entries(p.channels)) {
      let t = p.start;
      for (const x of rows) {
        if (x.start !== t || x.end <= x.start)
          errors.push("Gap or overlap " + n);
        t = x.end;
        total += x.end - x.start;
        if (x.id) {
          filled += x.end - x.start;
          let k = x.identity || x.id;
          if (!by.has(k)) by.set(k, []);
          by.get(k).push(x);
        }
      }
      if (t !== p.finish) errors.push("Incomplete horizon " + n);
    }
    for (const rows of by.values()) {
      rows.sort((a, b) => a.start - b.start);
      for (let i = 1; i < rows.length; i++)
        if (rows[i].start < rows[i - 1].end)
          errors.push("Duplicate simultaneous episode");
    }
    return {
      errors,
      total,
      filled,
      blocks: Object.values(p.channels).reduce((n, r) => n + r.length, 0),
    };
  }
  return {
    dailyChannel,
    dailyBlocks,
    days,
    H,
    valid,
    min,
    at,
    civil,
    parts,
    dow,
    validate,
    eligible,
    plan,
    audit,
    current,
  };
})();
if (typeof module !== "undefined") module.exports = UTV;

// YouTube reports broadcast state for both streams and premieres. The editorial
// classification is required in addition to provider confirmation.
UTV.allocateLive = function (catalogue, sportsHandles, asof) {
  const pool = new Set(sportsHandles.map(UTV.H));
  const candidates = catalogue.filter(
    (v) =>
      v.approved === true &&
      v.kind === "live" &&
      v.state === "live" &&
      v.actualStart &&
      v.actualStart <= asof &&
      !v.actualEnd &&
      v.public &&
      v.embeddable &&
      v.gb &&
      v.ageRestricted === false &&
      v.checked <= asof &&
      asof - v.checked < 5 * 60000 &&
      pool.has(UTV.H(v.handle)),
  );
  candidates.sort(
    (a, b) =>
      (b.priority || 0) - (a.priority || 0) ||
      a.actualStart - b.actualStart ||
      a.id.localeCompare(b.id),
  );
  const used = new Set();
  const result = {};
  for (const number of ["101", "102"]) {
    const event = candidates.find(
      (v) => !used.has(v.id) && !used.has(v.identity || v.id),
    );
    if (event) {
      used.add(event.id);
      used.add(event.identity || event.id);
      result[number] = event;
    }
  }
  return result;
};
