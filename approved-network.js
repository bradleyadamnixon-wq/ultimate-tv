/* The register owns editorial targets. The engine owns actual broadcast times. */
const ApprovedNetwork = (() => {
  const time = typeof UTV === 'undefined' ? require('./broadcast-engine.js') : UTV;
  const DAY = 86400000;
  const TRANSITION = 4000;
  const key = value => String(value || '').toLowerCase();
  const timestamp = value => typeof value === 'string' ? Date.parse(value) : NaN;
  const text = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const dateString = value => new Date(value).toISOString().slice(0, 10);
  const seriesMode = mode => ['sequential_archive', 'fixed_archive', 'fixed_archive_slot'].includes(mode);
  const optionalMode = mode => /special|marathon|seasonal/.test(mode || '');
  const liveMode = mode => /live/.test(mode || '');

  function compile(register) {
    const stations = register.networkPolicy.operatingHours.stations;
    const channels = register.channels;
    const creators = new Map(register.approvedCreators.map(row => [key(row.handle), row]));
    const programmes = new Map(register.approvedCreators.flatMap(row => row.programmes.map(p =>
      [p.id, { ...p, handle: key(row.handle) }])));
    const blocks = new Map(register.networkBlocks.map(row => [row.id, row]));
    const definitions = new Map([...programmes, ...blocks]);
    const classics = programmes.get('time-team-classics');
    definitions.set(classics.id, { ...blocks.get(classics.id), ...classics });
    const blockMembers = new Map([...blocks].map(([id, block]) => [id,
      [...programmes.values()].filter(programme => programme.id !== id && programme.channel === block.channel &&
        (block.sources || []).map(key).includes(programme.handle) &&
        (programme.block === id || programme.parentBlock === id ||
         text(programme.placement) === text(block.name))).map(programme => programme.id)]));
    const entries = register.rollingWeeklySchedule.entries;
    if (channels.map(c => c.number).join() !== '101,102,103,201,301,401,501' || creators.size !== 75 ||
        programmes.size !== 564 || blocks.size !== 70 || entries.length !== 236) throw Error('Unexpected programme register counts.');
    for (const e of entries) {
      if (!definitions.has(e.id) || !stations[e.channel] || !time.days.includes(e.day) ||
          (e.parentBlock && !blocks.has(e.parentBlock))) throw Error('Invalid reservation: ' + e.id);
      time.min(e.targetTime);
      if (e.targetEnd) time.min(e.targetEnd);
    }
    const parents = new Map();
    for (const e of entries.filter(row => !row.parentBlock)) {
      const k = e.channel + ':' + e.day;
      if (!parents.has(k)) parents.set(k, []);
      parents.get(k).push({ ...e, members: entries.filter(child =>
        child.parentBlock === e.id && child.channel === e.channel && child.day === e.day) });
    }
    for (const e of entries.filter(row => row.parentBlock)) {
      if (!parents.get(e.channel + ':' + e.day)?.some(parent => parent.id === e.parentBlock)) {
        throw Error('Missing parent reservation: ' + e.id);
      }
    }
    for (const rows of parents.values()) rows.sort((a, b) => time.min(a.targetTime) - time.min(b.targetTime));
    return { register, stations, channels, creators, programmes, blocks, definitions, parents, blockMembers };
  }

  function duration(value) {
    const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value || '');
    if (!match || !match.slice(1).some(Boolean)) return null;
    return Number(match[1] || 0) * 86400 + Number(match[2] || 0) * 3600 +
      Number(match[3] || 0) * 60 + Number(match[4] || 0);
  }

  const titleAliases = {
    'wwe-aaa': 'lucha libre aaa', 'itv-big-match': 'the big match revisited',
    'bios-rtw': 'reliving the war', 'wcw-nitro': 'monday nitro',
    'cult-podcast': 'cultaholic wrestling podcast', 'time-team-classics': 'time team',
    'jet-lag-main': 'jet lag the game', 'nrb-clocktower': 'blood on the clocktower',
    'nrb-board-game-club': 'board game club', 'nrb-house-rules': 'house rules'
  };

  const sportsEvidence = {
    'skypl-highlights': /\b(?:premier league highlights|highlights)\b/,
    'skyfootball-efl': /\b(?:efl|championship|league one|league two)\b/,
    'skyfootball-scotland': /\b(?:scottish premiership|scottish football|spl)\b/,
    'espnnl-eredivisie': /\b(?:eredivisie|eredivisie samenvatting)\b/,
    'espnnl-kkd': /\b(?:keuken kampioen divisie|kkd)\b/,
    'espnuk-laliga': /\b(?:laliga|la liga)\b/,
    'nhl-highlights': /\b(?:nhl|game highlights)\b/,
    'ecb-highlights': /\b(?:england|test match|odi)\b/,
    'skycricket-highlights': /\b(?:test|odi|ashes)\b/,
    'hundred-highlights': /\b(?:women s|men s|match)\b/,
    'tna-ppv': /\b(?:bound for glory|slammiversary|turning point|genesis)\b/,
    'efl-standard': /\bhighlights\b/,
    'itv-classic': /\b(?:first division archive|fa cup archive|classic football)\b/,
    'nhl-classic': /\b(?:classic|rewind|from the vault)\b/
  };

  const footballHighlights = new Set([
    'skypl-highlights', 'skyfootball-efl', 'skyfootball-scotland', 'skyfootball-europe',
    'espnnl-eredivisie', 'espnnl-kkd', 'espnuk-laliga', 'efl-standard', 'efl-extended',
    'itv-england', 'itv-ligue1', 'uefa-ucl', 'uefa-uwcl', 'efl-round-up', 'overtime-european-review'
  ]);
  const isFootballHighlights = (row, id) => row.kind === 'highlight' && footballHighlights.has(id);

  const freshnessOverrides = {
    'nhl-breakfast': 48, 'espn-fc-daily': 72, 'nhl-highlights': 48, 'thg-news': 48,
    'cultaholic-breakfast': 48, 'wwe-aaa': 168, 'mlw-fusion': 168, 'tna-sunday': 168,
    'wts-news': 336, 'european-football-after-hours': 72
  };

  function maxAgeHours(network, def) {
    const override = network.register.programmingFreshnessHours?.[def.id] ?? def.maxUploadAgeHours;
    if (override === false) return null;
    if (Number.isFinite(override) && override > 0) return override;
    if (freshnessOverrides[def.id]) return freshnessOverrides[def.id];
    if (seriesMode(def.mode) || /archive|classic|marathon/.test(def.mode || '')) return null;
    if (footballHighlights.has(def.id)) return 72;
    if (/news/.test(text(def.name)) && /^10/.test(def.channel)) return 48;
    if (/news/.test(text(def.name)) && def.channel === '301') return 336;
    if (/podcast/.test(text(def.name))) return 336;
    if (def.channel === '201' && (def.premiere || def.slot)) return 720;
    if (/dynamic|daily|time_sensitive/.test(def.mode || '')) return 48;
    return null;
  }

  function fresh(network, def, row, start) {
    if (!def || !row) return false;
    if (/\b(?:preview|prediction|watchalong|watch along)\b/.test(text(row.title || row.identity))) return false;
    const limit = maxAgeHours(network, def);
    return limit === null || start - timestamp(row.publishedAt) <= limit * 3600000;
  }

  const quizFormats = new Set(['episode', 'clip', 'highlight', 'feature']);
  const relatedBlockFormats = {
    'quiz-time': row => quizFormats.has(row.kind) && row.duration >= 60 && row.duration <= 4200,
    'geoff-transport-hour': row => ['episode', 'feature', 'documentary'].includes(row.kind),
    'simply-main': row => ['episode', 'feature', 'documentary'].includes(row.kind),
    'simon-world': row => ['episode', 'feature', 'documentary'].includes(row.kind)
  };

  function effectiveMatches(network, row) {
    const matches = new Set(row.matches || []);
    for (const [parent, members] of network.blockMembers || []) {
      if (members.some(member => matches.has(member)) &&
          (relatedBlockFormats[parent]?.(row) ?? true)) matches.add(parent);
    }
    return [...matches];
  }

  function candidates(network, report) {
    const result = [];
    for (const source of report.creators) {
      const handle = key(source.handle);
      const creator = network.creators.get(handle);
      if (!creator || creator.channelId !== source.channelId) continue;
      for (const raw of source.videos || []) {
        if (!time.valid(raw.id)) continue;
        const title = text(raw.title), details = String(raw.description || '');
        const seconds = duration(raw.duration);
        const region = raw.regionRestriction;
        const uk = !region?.blocked?.includes('GB') && (!region?.allowed || region.allowed.includes('GB'));
        const tags = [];
        if (/youtube\.com\/shorts\//i.test(details) && details.includes('/shorts/' + raw.id)) tags.push('short');
        else if (/#(?:shorts|youtubeshorts)\b/i.test(details + ' ' + raw.title)) tags.push('suspected-short');
        if (/\b(?:trailer|teaser|sneak peek|promo)\b/.test(title)) tags.push('promotion');
        const kind = /\bmarathon\b/.test(title) || (seconds >= 10800 && /\b(archive|compilation)\b/.test(title)) ? 'marathon'
          : /\b(?:best (?:singles |tag team )?matches|best of nitro|compilation)\b/.test(title) ? 'compilation'
          : /\b(highlights?|top 10|goals of)\b/.test(title) ? 'highlight'
          : /\b(full match|full event|full game|full show|full race)\b/.test(title) ? 'event replay'
          : /\b(podcast|episode \d+.*pod)\b/.test(title) ? 'podcast'
          : /\b(documentary|full documentary)\b/.test(title) ? 'documentary'
          : /\b(compilation|best of)\b/.test(title) ? 'compilation'
          : /\b(interview|reaction|analysis|press conference)\b/.test(title) ? 'analysis'
          : /\b(live stream|livestream|stream replay)\b/.test(title) ? 'recording'
          : /\b(full episode|episode \d+|s\d+\s*ep?\d+)\b/.test(title) ? 'episode'
          : /\b(part \d+|chapter \d+)\b/.test(title) ? 'multipart' : 'feature';
        const matches = creator.programmes.filter(p => {
          const phrase = titleAliases[p.id] || text(p.name);
          const match = phrase.length >= 7 && (' ' + title + ' ').includes(' ' + phrase + ' ');
          const sports = sportsEvidence[p.id]?.test(title) &&
            (kind === 'highlight' || ['itv-classic', 'nhl-classic'].includes(p.id));
          return match || sports || p.id === 'tna-marathons' && kind === 'marathon' && /\bi?mpact\b/.test(title);
        }).map(p => p.id);
        // An explicit competition or format can qualify a block candidate, never the source alone.
        for (const block of network.blocks.values()) {
          if (!(block.sources || []).map(key).includes(handle)) continue;
          if ((block.id === 'nhl-breakfast' && kind === 'highlight' && /\b(nhl|game highlights)\b/.test(title)) ||
              (block.id === 'efl-round-up' && kind === 'highlight' && /\b(efl|championship|league one|league two)\b/.test(title)) ||
              (block.id === 'espn-fc-daily' && /\bespn fc\b/.test(title) && ['analysis', 'feature', 'highlight'].includes(kind)) ||
              (block.id === 'overtime-european-review' && kind === 'highlight' && /\b(champions league|europa league|conference league)\b/.test(title))) {
            matches.push(block.id);
          }
        }
        if (handle === 'thechase' && /\bthe chase\b/.test(title) && seconds >= 60) matches.push('chase-main');
        if (handle === 'millionaireuk' && /\bwho wants to be a millionaire\b/.test(title) && seconds >= 60) matches.push('millionaire-main');
        result.push({ id: raw.id, handle, channelId: source.channelId, title: raw.title ?? '',
          publishedAt: raw.publishedAt, duration: seconds, embeddable: raw.embeddable === true, uk,
          public: null, ageAppropriate: null, reviewed: false, kind, flags: tags,
          matches: [...new Set(matches)], identity: text(raw.title) || raw.id,
          disposition: !seconds || !raw.embeddable || !uk || tags.includes('short') || tags.includes('promotion') ? 'excluded' : 'review' });
      }
    }
    return result;
  }

  const cleared = row => row?.reviewed === true || row?.clearance === 'programme-rule';

  function classifyUpload(network, creator, item, checkedAt) {
    if (item?.snippet?.channelId !== creator.channelId) return null;
    const [candidate] = candidates(network, { creators: [{ handle: creator.handle, channelId: creator.channelId,
      videos: [{ ...item.snippet, ...item.contentDetails, ...item.status, id: item.id }] }] });
    if (!candidate) return null;
    const rating = item.contentDetails?.contentRating?.ytRating;
    const row = { ...candidate, checkedAt, foundAt: timestamp(checkedAt),
      public: item.status?.privacyStatus === 'public' && item.status?.uploadStatus === 'processed' &&
        item.snippet.liveBroadcastContent === 'none',
      ageAppropriate: Boolean(item.contentDetails && (!rating || rating === 'ytUnrated')) };
    if (!eligible({ ...row, reviewed: true, approvedAt: checkedAt }, timestamp(checkedAt) + 1, false)) {
      return { ...row, disposition: 'excluded' };
    }
    const rated = classifyEvidence(network, row, item.snippet.description, item.contentDetails?.dimension);
    return rated.ruleEvidence ? { ...rated, clearance: 'programme-rule', approvedAt: checkedAt } : rated;
  }

  function classifyEvidence(network, row, description, dimension) {
    const title = text(row.title);
    const details = text(description);
    if (/\b(?:watchalong|watch along|fan reaction|classic highlights|throwback|prediction|preview|spoilers?|members only|subscriber only|graphic violence|uncensored|explicit|extended trailer)\b/.test(title) ||
        /\b(?:contains graphic violence|strong sexual content|members only video|not suitable for children)\b/.test(details) ||
        row.duration < 180 || dimension === '3d') return row;

    const evidence = new Map();
    if (row.handle === 'nhl' && row.kind === 'highlight' && row.duration <= 1800 &&
        row.matches.includes('nhl-breakfast')) evidence.set('nhl-breakfast', 'Official NHL game highlights');
    if (row.handle === 'thehockeyguy' && row.duration <= 3600 &&
        /\b(?:nhl game reviews?|review of (?:tonight s|today s|last night s) nhl games?)\b/.test(title)) {
      evidence.set('nhl-breakfast', 'Registered Hockey Guy game review');
    }

    for (const id of row.matches) {
      const def = network.programmes.get(id);
      if (!def || liveMode(def.mode)) continue;
      const phrase = titleAliases[id] || text(def.name);
      const exactBrand = phrase.length >= 9 && phrase.split(' ').length >= 2 && (' ' + title + ' ').includes(' ' + phrase + ' ') &&
        !/^(?:full|live|daily|weekly|classic|highlights|news|analysis|team|historical|standalone)\b/.test(phrase);
      const competition = sportsEvidence[id]?.test(title) && row.kind === 'highlight' &&
        /highlights|round.up|efl|scotland|eredivisie|laliga|kkd/.test(id) && row.duration <= 1800;
      const fullFormat = ['episode', 'podcast', 'documentary', 'event replay'].includes(row.kind) && row.duration >= 720;
      const marathon = id === 'tna-marathons' && row.kind === 'marathon' && row.duration >= 10800;
      if (competition || exactBrand && fullFormat || marathon) {
        evidence.set(id, competition ? 'Competition and highlights format' : marathon ? 'Classic iMPACT! archive marathon' :
          'Commissioned title and full-length format');
      }
    }
    // A commissioned block can accept an explicitly classified edition from one of its registered sources.
    for (const id of ['efl-round-up', 'espn-fc-daily', 'overtime-european-review']) {
      if (row.matches.includes(id) && row.duration >= 120 && row.duration <= 3600) {
        evidence.set(id, 'Registered source and explicit block format');
      }
    }
    if (network.blocks.get('the-hundred-tonight')?.sources.map(key).includes(row.handle) &&
        /\b(?:the hundred|hundred highlights)\b/.test(title) &&
        /\b(?:highlights|post match interview|match reaction)\b/.test(title) && row.duration <= 1800) {
      evidence.set('the-hundred-tonight', 'Official tournament match coverage');
    }
    if (row.duration >= 180 && row.duration <= 4200 && row.matches.some(id => ['chase-main', 'millionaire-main'].includes(id)) &&
        quizFormats.has(row.kind)) {
      const id = row.handle === 'thechase' ? 'chase-main' : 'millionaire-main';
      evidence.set(id, 'Official quiz episode or contestant round');
    }
    if (row.handle === 'simplyrailway' && row.duration >= 480 && row.duration <= 5400 &&
        /\b(?:railway|train|rail|sleeper|locomotive)\b/.test(title + ' ' + details) &&
        /journey|ride|review|aboard|class|night|hours|inside|travel/.test(title + ' ' + details) && row.kind === 'feature') {
      evidence.set('simply-main', 'Official rail journey with travel format evidence');
    }
    if (row.handle === 'tomskaandfriends' && /\btryhards\b/.test(title) &&
        row.duration >= 720 && row.duration <= 5400 && row.kind === 'feature') {
      evidence.set('tomska-friends-tryhards', 'Exact named TryHards edition');
    }
    if (row.handle === 'uandlaughs' && /\bquestion team\b/.test(title) &&
        row.kind === 'episode' && row.duration >= 900) evidence.set('ulaughs-question-team', 'Full Question Team episode');
    if (row.handle === 'workthespace' && row.duration >= 720 && row.duration <= 5400 &&
        /\bfm(?:26|27)\b/.test(title) && /#\s*\d+\b/.test(row.title)) {
      const id = /\bpark to prem\b/.test(title) ? 'wts-park' :
        /\bcoventry city\b/.test(title) ? 'wts-coventry' : /\bzero to hero\b/.test(title) ? 'wts-zero' : null;
      if (id) evidence.set(id, 'Named Football Manager career and explicit episode number');
    }
    if (row.handle === 'infrastructurist' && row.duration >= 900 && row.duration <= 5400 &&
        /\bcities skylines\b/.test(title + ' ' + details) &&
        /\b(?:new city|realistic city|city building|new map)\b/.test(title) &&
        !row.matches.some(id => id !== 'infra-city-builders' && network.programmes.get(id)?.episodeOrder)) {
      evidence.set('infra-city-builders', 'Registered city builder and explicit new-build format');
    }
    if (row.handle === 'realcivilengineergaming' && row.duration >= 720 && row.duration <= 4800 &&
        /\b(?:engineering project|engineering challenge|engineering gone wrong)\b/.test(title) &&
        !row.matches.some(id => id !== 'engineering-gone-wrong' && network.programmes.get(id)?.episodeOrder)) {
      evidence.set('engineering-gone-wrong', 'Named standalone engineering format');
    }
    if (row.handle === 'cultaholic' && row.duration >= 300 && row.duration <= 2700 &&
        /^what happened at wwe\b/.test(title) && /\b(?:survivor series|royal rumble|wrestlemania|summerslam|war games|money in the bank)\b/.test(title)) {
      evidence.set('cultaholic-breakfast', 'Official recent WWE event recap');
    }
    const blockSource = id => (network.blocks.get(id)?.sources || []).map(key).includes(row.handle);
    if (row.handle === 'thehockeyguy' && row.duration >= 300 && row.duration <= 2700 &&
        /\b(?:nhl news|injury updates?|waiver claims?|league news)\b/.test(title) && row.kind === 'feature') {
      evidence.set('thg-news', 'Registered hockey news creator and explicit news format');
    }
    if (blockSource('from-the-vault') && row.kind === 'event replay' &&
        /\bfull match\b/.test(title) && /\b(?:19\d{2}|20[012]\d)\b/.test(title)) {
      evidence.set('from-the-vault', 'Official complete individual match with an archive year');
    }
    if (row.handle === 'geofftech2' && row.duration >= 480 && row.duration <= 3600 &&
        ['feature', 'documentary'].includes(row.kind) && /\b(?:station|railway|underground|train|transport)\b/.test(title)) {
      evidence.set('geoff-transport-hour', 'Registered lead creator and transport subject');
    }
    if (row.handle === 'simonwilson12' && row.duration >= 1500 && row.duration <= 5400 &&
        row.kind === 'feature' && /\b(?:train|road trip|sleeper|travel|i (?:took|flew|went)|visited)\b/.test(title) &&
        /\b(?:america|american|europe|africa|asia|australia|kazakhstan|italy|france|japan|sleeper train)\b/.test(title)) {
      evidence.set('simon-world', 'Registered lead creator and full travel adventure');
    }
    if (blockSource('world-at-war') && row.duration >= 1200 && row.duration <= 7200 &&
        ['feature', 'documentary'].includes(row.kind) &&
        /\b(?:second world war|world war (?:2|ii)|ww2|wwii|first world war|world war (?:1|i)|ww1)\b/.test(title) &&
        !/\b(?:graphic footage|raw footage|uncensored|executions?)\b/.test(title + ' ' + details)) {
      evidence.set('world-at-war', 'Approved historian and explicit wartime documentary subject');
    }
    const standaloneTruckRoute = row.handle === 'joedobsongaming' && row.kind === 'feature' &&
      row.duration >= 1200 && row.duration <= 4500 && /\beuro truck simulator 2\b/.test(title) &&
      /\b(?:hauling|taking|crossing|driving|on the road)\b/.test(title) &&
      !/\b(?:episode|part|preview)\b/.test(title);
    if (standaloneTruckRoute) evidence.set('simulation-station', 'Commissioned standalone Euro Truck Simulator 2 route');
    const matches = [...evidence.keys()];
    if (!matches.length) return row;

    // Ambiguous episode numbering remains editorial work. Accept explicit season/episode pairs only.
    const sequential = matches.filter(id => {
      const def = network.definitions.get(id);
      return seriesMode(def.mode) || def.episodeOrder || id === 'jet-lag-main';
    });
    let sequence;
    if (sequential.length || matches.some(id => /^wts-(park|coventry|zero)$/.test(id))) {
      const numbered = /(?:\bs(\d{1,2})\s*ep?(\d{1,3})\b|\b(?:season|series)\s+(\d{1,2})\s+episode\s+(\d{1,3})\b)/i.exec(row.title);
      const career = matches.length === 1 && /^wts-(park|coventry|zero)$/.test(matches[0]) && /#\s*(\d+)\b/.exec(row.title);
      if (career && Number(career[1]) > 0) {
        sequence = { run: matches[0], position: Number(career[1]), verified: true,
          track: matches[0] === 'wts-park' ? 'current' : 'classic' };
      } else {
        if (matches.length !== 1 || !numbered || !(Number(numbered[2] || numbered[4]) > 0)) return row;
        const season = Number(numbered[1] || numbered[3]);
        sequence = { run: 'season-' + season, runOrder: season, position: Number(numbered[2] || numbered[4]),
          verified: true, track: seriesMode(network.definitions.get(matches[0]).mode) ? 'classic' : 'current' };
      }
    }
    return { ...row, matches, sequence, simulationTheme: standaloneTruckRoute ? 'Euro Truck Simulator 2' : undefined, ruleEvidence: Object.fromEntries(evidence), marathonApproved: evidence.has('tna-marathons') };
  }

  function opening(network, channel, day) {
    const hours = network.stations[channel];
    return time.at(day, time.min(['Sat', 'Sun'].includes(time.dow(day)) ? hours.weekendOpening : hours.opening));
  }

  function eligible(v, cutoff, proxy) {
    const published = timestamp(v?.publishedAt);
    if (!v || !time.valid(v.id) || !Number.isFinite(published) || published >= cutoff ||
        !Number.isFinite(v.duration) || v.duration <= 0 || v.embeddable !== true || v.uk !== true ||
        (v.flags || []).some(flag => ['short', 'suspected-short', 'promotion'].includes(flag))) return false;
    if (proxy) return v.disposition !== 'excluded';
    const checked = timestamp(v.checkedAt);
    const admittedAt = v.reviewed === true ? timestamp(v.approvedAt) : checked;
    const admittedToday = v.admissionCutoff === cutoff && Number.isFinite(admittedAt) &&
      admittedAt >= cutoff && time.at(time.civil(admittedAt), 0) === cutoff;
    return v.public === true && v.ageAppropriate === true && cleared(v) &&
      Number.isFinite(checked) && cutoff - timestamp(v.verifiedAt || v.checkedAt) < 30 * DAY &&
      (admittedToday || checked < cutoff && timestamp(v.approvedAt) < cutoff);
  }

  function verifiedOriginalDate(row) {
    const date = row?.originalBroadcastAt || row?.originalEventAt || (row?.sequence?.verified && row.sequence.originalAt);
    const ms = timestamp(date);
    return Number.isFinite(ms) ? dateString(ms) : null;
  }

  function seasonActive(network, def, broadcastDate) {
    const hundred = def.id === 'the-hundred-tonight' || def.id.startsWith('hundred-');
    if (!hundred && !def.activeWhen && !/seasonal/.test(def.mode || '')) return true;
    return Boolean(network.register.activeOccurrences?.some(row => row.broadcastDate === broadcastDate &&
      (row.id === def.id || hundred && row.id === 'the-hundred-tonight')));
  }

  function supports(v, def, network) {
    if (!def || liveMode(def.mode) || !effectiveMatches(network, v).includes(def.id)) return false;
    const owner = network.creators.get(key(v.handle));
    if (!owner || owner.channelId !== v.channelId) return false;
    if (def.handle && def.handle !== key(v.handle)) return false;
    if (def.sources?.length && !def.sources.map(key).includes(key(v.handle))) return false;
    if (v.kind === 'marathon' && !/marathon/.test(def.id)) return false;
    if (/\b(?:trailer|teaser|sneak peek|promo|watchalong)\b/.test(text(v.title || v.identity)) ||
        v.duration < 60 && !(def.shortForm === true && v.reviewed && v.kind !== 'promotion')) return false;
    if (def.id === 'time-team-classics') return v.kind === 'episode' &&
      v.duration >= 1200 && v.duration <= 4500 && v.sequence?.verified === true;
    if (def.id === 'mlw-fusion') return v.kind === 'episode' && v.duration >= 1500 &&
      !/\b(?:full match|highlights|compilation|best of)\b/.test(text(v.title || v.identity));
    if (def.id === 'wcw-nitro') return v.kind === 'episode' && v.duration >= 2400 &&
      !/\b(?:best (?:singles |tag team )?matches|best of|compilation|highlights|recap)\b/.test(text(v.title || v.identity));
    if ((seriesMode(def.mode) || def.episodeOrder) && ['compilation', 'event replay', 'highlight', 'multipart'].includes(v.kind)) return false;
    if (relatedBlockFormats[def.id] && !relatedBlockFormats[def.id](v)) return false;
    return def.id !== 'tna-sunday' || v.duration <= 10800 &&
      ['highlight', 'episode', 'analysis', 'feature'].includes(v.kind);
  }

  function sequenceKey(v, track) {
    const sequence = v.sequence;
    if (!sequence?.verified || sequence.track !== track || !sequence.run ||
        !Number.isInteger(sequence.position) || sequence.position < 1) return null;
    return sequence.run;
  }

  function plan(network, catalogue, { firstDay = time.civil(Date.now()), days = 7, proxy = false, history = [], cursors: initial = {}, episodeHistory = {}, visibleFrom = firstDay, frozen = {} } = {}) {
    const out = Object.fromEntries(network.channels.map(c => [c.number, []]));
    const ledger = [...history];
    const last = new Map();
    const byIdentity = new Map();
    const cursors = { ...initial };
    const deferred = [];
    const unavailable = [];
    const decisions = {};
    const matchIndex = new Map();
    const byId = new Map(catalogue.map(video => [video.id, video]));
    const airedBlocks = new Map(network.channels.map(channel => [channel.number, []]));
    for (const video of catalogue) for (const id of effectiveMatches(network, video)) {
      if (!matchIndex.has(id)) matchIndex.set(id, []);
      matchIndex.get(id).push(video);
    }
    const identities = row => new Set([row.id, row.identity || row.id]);
    function record(row) {
      ledger.push(row);
      for (const k of identities(row)) {
        last.set(k, Math.max(last.get(k) || 0, row.start));
        if (!byIdentity.has(k)) byIdentity.set(k, []);
        byIdentity.get(k).push(row);
      }
    }
    ledger.splice(0).sort((a, b) => a.start - b.start).forEach(record);
    const conflict = (v, start, end) => [...identities(v)].some(k =>
      (byIdentity.get(k) || []).some(row => row.start < end && row.end > start));

    for (let day = firstDay; day < firstDay + days * DAY; day += DAY) {
      const cutoff = time.at(day, 0), midnight = time.at(day + DAY, 0), weekday = time.dow(day);
      const broadcastDate = dateString(day);
      for (const [key, previous] of Object.entries(episodeHistory)) {
        if (previous.broadcastDate < broadcastDate) cursors[key] = Math.max(cursors[key] || 1, previous.next);
      }
      const allowed = new Set(catalogue.filter(v => eligible(v, cutoff, proxy)));
      const locked = frozen[broadcastDate] || {};
      const queues = network.channels.map(({ number }) => {
        const open = opening(network, number, day);
        const prefix = locked[number] || [];
        const boundary = Math.max(open, prefix.at(-1)?.end || open);
        const previous = prefix.at(-1)?.id ? prefix.at(-1) : null;
        return { number, cursor: boundary, open, nextOpening: opening(network, number, day + DAY),
          entries: (network.parents.get(number + ':' + weekday) || [])
            .filter(row => time.at(day, time.min(row.targetTime)) >= boundary), previous };
      });
      const lockedAirings = Object.values(locked).flat().filter(row => row.id).sort((a, b) => a.start - b.start);
      for (const row of lockedAirings) {
        record(row);
        if (row.progression) cursors[row.progression.key] = Math.max(cursors[row.progression.key] || 1, row.progression.next);
      }
      for (const q of queues) {
        const blocks = new Map();
        for (const row of locked[q.number] || []) {
          if (!row.id || !row.reservation || row.catchup) continue;
          const id = row.reservation.id, target = row.reservation.target;
          const key = id + ':' + target;
          if (!blocks.has(key)) blocks.set(key, { id, name: network.definitions.get(id)?.name || row.title,
            key: q.number + ':' + target, end: row.end, rows: [] });
          const block = blocks.get(key);
          block.rows.push(row);
          block.end = row.end;
        }
        airedBlocks.get(q.number).push(...blocks.values());
      }
      const keep = day >= visibleFrom;
      if (keep) for (const [number, rows] of Object.entries(locked)) out[number].push(...rows);
      const add = (q, row) => {
        if (keep) out[q.number].push({ ...row, channel: q.number, broadcastDate });
      };
      const gap = (q, end, kind = 'intermission', diagnostics) => {
        if (end <= q.cursor) return;
        add(q, { id: null, kind, title: kind === 'off_air' ? 'Off Air' : 'Station ident', start: q.cursor, end, ...(diagnostics ? { diagnostics } : {}) });
        q.cursor = end;
        q.previous = null;
      };

      function ranked(pool, start) {
        const aired = v => Math.max(...[...identities(v)].map(k => last.get(k) || 0));
        return pool.sort((a, b) => Number(start - aired(a) < 7 * DAY) - Number(start - aired(b) < 7 * DAY) ||
          aired(a) - aired(b) || timestamp(b.publishedAt) - timestamp(a.publishedAt) || a.id.localeCompare(b.id));
      }

      function pick(q, definition, start, end, { replay = false, archive = false, marathon = false, filter = () => true, footballFallback = false } = {}) {
        if (!seasonActive(network, definition, broadcastDate)) return undefined;
        const pool = matchIndex.get(definition.id) || [];
        const track = seriesMode(definition.mode) || definition.id === 'fm-classics' || archive ? 'classic' : 'current';
        const ordered = ['fm-daily', 'fm-classics'].includes(definition.id) || seriesMode(definition.mode) || Boolean(definition.episodeOrder) || definition.id === 'jet-lag-main' ||
          pool.some(v => v.sequence?.track === track);
        const reservation = q.reservation;
        const diagnosticKey = reservation ? [q.number, definition.id,
          definition.id === reservation.id ? reservation.target : q.reservationMemberTarget,
          definition.id === reservation.id ? '' : reservation.id].join('|') : null;
        const diag = diagnosticKey ? decisions[diagnosticKey] ||= {} : q.gapChecks;
        const reject = reason => {
          if (diag) diag[reason] = (diag[reason] || 0) + 1;
          return false;
        };
        const activeRun = definition.id === 'time-team-classics' && pool.find(v => {
          const run = sequenceKey(v, 'classic');
          const next = run && cursors[definition.id + ':classic:' + run];
          return next > 1 && !(Number.isInteger(v.sequence.totalEpisodes) && next > v.sequence.totalEpisodes);
        })?.sequence.run;
        const rows = pool.filter(v => {
          if (!allowed.has(v)) return reject('eligibility');
          if (!filter(v)) return reject('repeatOrRotation');
          if (!supports(v, definition, network)) return reject('programmeRule');
          if (definition.id === 'simulation-station' &&
              v.simulationTheme !== network.programmes.get(definition.id)?.dayThemes?.[weekday]) return reject('dayTheme');
          if (start + v.duration * 1000 > end) return reject('runtimeExceedsWindow');
          if (conflict(v, start, start + v.duration * 1000)) return reject('simultaneousDuplicate');
          if ((v.kind === 'marathon') !== marathon || marathon && !proxy && v.marathonApproved !== true) return reject('format');
          if (!fresh(network, definition, v, start)) return reject('outsideProgrammeRecency');
          const prior = (byIdentity.get(v.identity || v.id) || []).filter(row => row.programmeId === definition.id &&
            row.channel === q.number && row.end <= start);
          if (replay) return prior.some(row => !row.catchup && start - row.end <= 7 * DAY) || reject('noPriorBroadcast');
          // Do not treat upload dates as verified episode ordering or skip an unavailable first episode.
          const run = sequenceKey(v, track);
          if (ordered && (!run || activeRun && run !== activeRun || v.sequence.position !== (cursors[definition.id + ':' + track + ':' + run] || 1))) return reject('requiredEpisodeOrder');
          if (footballFallback && !isFootballHighlights(v, definition.id)) return reject('format');
          return true;
        });
        if (replay) return rows.sort((a, b) => (last.get(b.identity || b.id) || 0) - (last.get(a.identity || a.id) || 0))[0];
        const available = ranked(rows, start);
        if (definition.id === 'quiz-time' && !replay) available.sort((a, b) =>
          Number(b.kind === 'episode') - Number(a.kind === 'episode'));
        if (definition.id === 'nhl-breakfast' && !replay) available.sort((a, b) =>
          Number(a.handle !== 'nhl') - Number(b.handle !== 'nhl') ||
          Number(!/anaheim|ducks/i.test(a.title || a.identity)) - Number(!/anaheim|ducks/i.test(b.title || b.identity)));
        if (ordered && track === 'classic') available.sort((a, b) =>
          (a.sequence.runOrder ?? Infinity) - (b.sequence.runOrder ?? Infinity) ||
          timestamp(a.sequence.originalAt || a.publishedAt) - timestamp(b.sequence.originalAt || b.publishedAt) ||
          a.id.localeCompare(b.id));
        if (archive || datedBlock(definition)) return available[0];
        return available.find(v => !last.has(v.identity || v.id)) ||
          (definition.fallback || /archive/.test(definition.mode || '') ? available[0] : undefined);
      }

      function datedBlock(def) { return network.blocks.has(def.id) || /dynamic|daily|next_day/.test(def.mode || ''); }

      function air(q, v, definition, target, mode, endLimit, blockRerun) {
        let start = Math.max(q.cursor, target);
        const hasTransition = q.previous && q.previous.end === start;
        if (hasTransition) start += TRANSITION;
        const end = start + v.duration * 1000;
        if (start >= midnight || end > endLimit || conflict(v, start, end)) return false;
        if (hasTransition) add(q, { id: null, kind: 'ident', title: 'Station ident', start: q.cursor, end: start });
        else gap(q, start);
        const row = { id: v.id, identity: v.identity || v.id,
          title: definition.name, description: v.publicDescription || '',
          programmeId: definition.id, target, start, end, channel: q.number, broadcastDate,
          kind: mode, catchup: mode === 'repeat' || mode === 'block_rerun', delaySeconds: Math.round((start - target) / 1000) };
        if (q.reservation) row.reservation = q.reservation;
        if (blockRerun) Object.assign(row, blockRerun);
        add(q, row);
        record(row);
        q.cursor = end;
        q.previous = row;
        if (mode !== 'repeat' && mode !== 'archive_repeat' && mode !== 'block_rerun') {
          const track = mode === 'archive' || definition.id === 'fm-classics' || seriesMode(definition.mode) ? 'classic' : 'current';
          const run = sequenceKey(v, track);
          if (run) {
            const key = definition.id + ':' + track + ':' + run;
            const next = v.sequence.position + 1;
            cursors[key] = next;
            row.progression = { key, next };
          }
        }
        return true;
      }

      const replayedToday = new Set();
      function blockReplay(q, end, reservationId) {
        const explicit = Boolean(reservationId);
        const selected = airedBlocks.get(q.number).flatMap(block => {
          if (explicit && block.id !== reservationId || q.cursor - block.end >= 7 * DAY ||
              block.rerunDay === broadcastDate) return [];
          if (!explicit && replayedToday.has(q.number + ':' + block.id)) return [];
          if (!explicit && q.entries.some(row => row.kind !== 'repeat' && row.id === block.id)) return [];
          if (!explicit && q.entries.some(row => row.kind === 'repeat' && row.id === block.id)) return [];
          const ready = Math.max(q.cursor, explicit ? 0 : block.holdUntil || 0, block.end + (explicit ? 0 : 2 * 3600000));
          let next = ready + (q.previous && ready === q.cursor ? TRANSITION : 0);
          for (const row of block.rows) {
            const video = byId.get(row.id);
            if (!allowed.has(video) || !supports(video, network.definitions.get(row.programmeId), network)) return [];
            const def = network.definitions.get(row.programmeId);
            if (!seasonActive(network, def, broadcastDate) || !fresh(network, def, video, next)) return [];
            if (!explicit && (byIdentity.get(video.identity || video.id) || []).some(airing =>
              airing.start >= cutoff && (airing.catchup || airing.kind === 'archive_repeat'))) return [];
            const finish = next + video.duration * 1000;
            if (next >= midnight || finish > end || conflict(video, next, finish)) return [];
            next = finish + TRANSITION;
          }
          return [{ block, ready }];
        }).sort((a, b) => a.ready - b.ready || b.block.end - a.block.end || a.block.id.localeCompare(b.block.id))[0];
        return selected;
      }

      function airReplay(q, replay, end) {
        const { block } = replay;
        const metadata = { blockTitle: block.name, rerunOf: block.key };
        for (const row of block.rows) {
          air(q, byId.get(row.id), network.definitions.get(row.programmeId), q.cursor, 'block_rerun', end, metadata);
        }
        block.rerunDay = broadcastDate;
        replayedToday.add(q.number + ':' + block.id);
      }

      const archiveByChannel = Object.fromEntries(network.channels.map(({ number }) => [number,
        [...network.programmes.values(), ...network.blocks.values()].filter(p => p.channel === number &&
          (number === '101' && footballHighlights.has(p.id) || network.programmes.has(p.id) &&
          (/archive|dynamic|^flexible/.test(p.mode) && !p.premiere ||
          /^(fixed_premiere|weekly_block)$/.test(p.mode) && !p.episodeOrder &&
            !/conditional|overnight|after midnight|spoiler/i.test(p.placement || ''))))]));

      const fillGap = (q, end) => {
        if (end <= q.cursor) return;
        const start = q.cursor + (q.previous ? TRANSITION : 0);
        q.gapChecks = {};
        const canMarathon = (q.number === '103' && weekday === 'Thu' &&
          !q.entries.some(row => ['wcw-nitro', 'from-the-vault'].includes(row.id))) ||
          (q.number !== '103' && ['Sat', 'Sun'].includes(weekday));
        const selections = archiveByChannel[q.number].flatMap(def => {
          const marathon = /marathon/.test(def.id);
          if (marathon && !canMarathon) return [];
          const recoverySlot = /fixed_premiere|weekly_block/.test(def.mode);
          const footballFallback = q.number === '101' && footballHighlights.has(def.id);
          const archive = /archive/.test(def.mode) || recoverySlot || footballFallback;
          const aired = v => Math.max(last.get(v.id) || 0, last.get(v.identity || v.id) || 0);
          const v = pick(q, def, start, end, { archive, marathon, footballFallback, filter: item => {
            if (recoverySlot && (item.sequence ||
                !['episode', 'documentary', 'event replay', 'feature', 'podcast', 'compilation'].includes(item.kind) ||
                /news|preview|reaction|highlights|daily/.test(def.id + ' ' + text(def.name)))) return false;
            const matches = effectiveMatches(network, item);
            const linked = reservation => reservation.kind !== 'repeat' &&
              (matches.includes(reservation.id) || reservation.members.some(member => matches.includes(member.id)));
            // Preserve the first eligible airing of both today's and tomorrow's flagship editions.
            const tomorrow = network.parents.get(q.number + ':' + time.dow(day + DAY)) || [];
            if (!last.has(item.identity || item.id) && tomorrow.some(reservation => {
              if (!linked(reservation)) return false;
              const programme = network.definitions.get(reservation.id);
              const target = time.at(day + DAY, time.min(reservation.targetTime));
              return (item.sequence || reservation.kind === 'premiere_or_archive' || programme?.mode === 'fixed_premiere') &&
                fresh(network, programme, item, target);
            })) return false;
            const reservations = q.entries.filter(linked);
            if (reservations.length) {
              const [reservation] = reservations;
              const reserved = network.definitions.get(reservation.id);
              if (item.sequence || reservations.length > 1 || network.blocks.has(reservation.id) || reservation.members.length ||
                  !reserved || seriesMode(reserved.mode) || reserved.episodeOrder) return false;
              const target = time.at(day, time.min(reservation.targetTime));
              const limit = reservation.targetEnd ?
                time.at(day, time.min(reservation.targetEnd === '00:00' ? '24:00' : reservation.targetEnd)) : q.nextOpening;
              const substitute = pick(q, reserved, target, limit, { filter: other =>
                !other.sequence && other.id !== item.id && (other.identity || other.id) !== (item.identity || item.id) &&
                !last.has(other.identity || other.id) });
              if (!substitute) return false;
            }
            const previous = aired(item);
            if (!previous || start - previous >= 7 * DAY) return true;
            if (!archive || marathon || seriesMode(def.mode) || item.sequence) return false;
            return previous < cutoff;
          } });
          if (!v) return [];
          const previous = aired(v);
          const archiveRepeat = previous && start - previous < 7 * DAY;
          return [{ def, v, mode: archiveRepeat ? 'archive_repeat' : marathon ? 'marathon' : archive ? 'archive' : 'programme',
            priority: archiveRepeat ? 3 : !archive ? -1 : seriesMode(def.mode) ? 0 : marathon ? 1 : 2,
            sameCreator: q.previous && byId.get(q.previous.id)?.handle === v.handle ? 1 : 0,
            previous: previous || 0, footballPublished: footballFallback ? timestamp(v.publishedAt) : 0 }];
        }).sort((a, b) => a.priority - b.priority || a.previous - b.previous ||
          b.footballPublished - a.footballPublished || a.sameCreator - b.sameCreator || a.def.id.localeCompare(b.def.id) || a.v.id.localeCompare(b.v.id));
        const next = selections[0];
        const rerun = (!next || next.mode === 'archive_repeat') && blockReplay(q, end);
        if (rerun && rerun.ready === q.cursor) {
          airReplay(q, rerun, end);
          q.gapChecks = null;
          return;
        }
        // Fill one item at a time to arbitrate overlap with the other stations.
        if (!next || !air(q, next.v, next.def, q.cursor, next.mode, end)) {
          gap(q, rerun ? Math.min(end, rerun.ready) : end, 'intermission', q.gapChecks);
        }
        q.gapChecks = null;
      };

      while (queues.length) {
        queues.sort((a, b) => a.cursor - b.cursor || a.number.localeCompare(b.number));
        const q = queues[0], e = q.entries[0];
        if (!e && q.cursor >= midnight) {
          // The final show may cross midnight. Closedown ends at the next configured opening.
          gap(q, q.nextOpening, 'off_air');
          queues.shift();
          continue;
        }
        const target = e ? time.at(day, time.min(e.targetTime)) : midnight;
        if (q.cursor < target) {
          q.reservation = null;
          fillGap(q, Math.min(target, midnight));
          continue;
        }
        if (!e) continue;
        q.entries.shift();
        q.reservation = { id: e.id, target };
        const definition = network.definitions.get(e.id);
        if (q.cursor >= midnight) {
          if (keep) deferred.push({ channel: q.number, broadcastDate, id: e.id, reason: 'Closedown target already passed.' });
          continue;
        }
        const start = q.cursor + (q.previous ? TRANSITION : 0);
        const replay = e.kind === 'repeat';
        const block = network.blocks.has(e.id);
        const nested = [...e.members];
        for (const member of definition.members || []) {
          if (network.definitions.has(member) && !nested.some(item => item.id === member)) {
            nested.push({ id: member, targetTime: e.targetTime });
          }
        }
        const memberTargets = nested.sort((a, b) => time.min(a.targetTime) - time.min(b.targetTime));
        const nominalEnd = e.targetEnd ? time.at(day, time.min(e.targetEnd === '00:00' ? '24:00' : e.targetEnd)) :
          q.entries.length ? time.at(day, time.min(q.entries[0].targetTime)) : midnight;
        const endLimit = replay || e.conditional ? Math.min(q.nextOpening, Math.max(start, nominalEnd)) : q.nextOpening;
        const seasonMatch = (matchIndex.get(e.id) || []).some(v => allowed.has(v) &&
          v.clearance === 'programme-rule' && timestamp(v.publishedAt) >= time.at(day - DAY, 0));
        const activated = seasonActive(network, definition, broadcastDate) &&
          (!(definition.activeWhen || definition.activation || optionalMode(definition.mode)) ||
          seasonMatch || network.register.activeOccurrences?.some(x => x.id === e.id && x.broadcastDate === broadcastDate));
        let aired = false;
        const ledgerStart = ledger.length;
        if (activated && replay && (block || memberTargets.length)) {
          const rerun = blockReplay(q, endLimit, e.id);
          if (rerun?.ready === q.cursor) {
            airReplay(q, rerun, endLimit);
            aired = true;
          } else {
            for (const edition of airedBlocks.get(q.number)) {
              if (edition.id === e.id) edition.holdUntil = endLimit;
            }
          }
        }
        if (activated && !aired && !replay && memberTargets.length) {
          for (const member of memberTargets) {
            const child = network.definitions.get(member.id);
            const anchor = time.at(day, time.min(member.targetTime));
            q.reservationMemberTarget = anchor;
            const t = Math.max(anchor, q.cursor) + (q.previous?.end === anchor || (q.previous && q.cursor >= anchor) ? TRANSITION : 0);
            const pairedNitro = e.id === 'monday-night-war' && child.id === 'bios-rtw' ?
              ledger.slice(ledgerStart).find(row => row.programmeId === 'wcw-nitro') : null;
            const pairedDate = pairedNitro && verifiedOriginalDate(byId.get(pairedNitro.id));
            const pairingRequired = e.id === 'monday-night-war' && child.id === 'bios-rtw';
            const v = t < midnight && (!pairingRequired || pairedDate) &&
              pick(q, child, t, endLimit, { replay: member.kind === 'repeat',
                filter: item => !pairingRequired || verifiedOriginalDate(item) === pairedDate });
            if (v && air(q, v, child, anchor, member.kind === 'repeat' ? 'repeat' : 'programme', endLimit)) aired = true;
            else if (keep) unavailable.push({ channel: q.number, broadcastDate, id: child.id, parent: e.id, target: anchor,
              reason: pairingRequired ? 'No verified Reliving the War review matched the scheduled Nitro original air date.' : undefined });
          }
        }
        if (activated && !aired && e.id !== 'monday-night-war' && !(replay && (block || memberTargets.length) &&
            airedBlocks.get(q.number).some(edition => edition.id === e.id))) {
          const archive = seriesMode(definition.mode) || /^archive$/.test(definition.mode || '');
          const mode = replay ? 'repeat' : archive ? 'archive' : e.kind === 'premiere_or_archive' ? 'premiere' : 'programme';
          const v = pick(q, definition, start, endLimit, { replay, archive });
          if (v) aired = air(q, v, definition, target, mode, endLimit);
          // An explicitly commissioned parent block can use its own tagged clips up to its target end.
          if (aired && block && !replay) {
            const limit = Math.min(nominalEnd, midnight);
            while (q.cursor < limit) {
              const extra = pick(q, definition, q.cursor + TRANSITION, limit, {
                filter: item => Math.max(last.get(item.id) || 0, last.get(item.identity || item.id) || 0) < cutoff
              });
              if (!extra ||
                  !air(q, extra, definition, q.cursor, 'programme', limit)) break;
            }
          }
        }
        if (aired && !replay && !(definition.activeWhen || definition.activation || optionalMode(definition.mode))) {
          const rows = ledger.slice(ledgerStart).filter(row => row.kind !== 'repeat' && row.kind !== 'block_rerun');
          // Record the edition as actually broadcast, including each member's original order.
          if (rows.length && !rows.some(row => byId.get(row.id)?.kind === 'marathon')) {
            const editions = airedBlocks.get(q.number);
            editions.push({ id: e.id, name: definition.name, key: q.number + ':' + rows[0].start,
              end: rows.at(-1).end, rows });
            while (editions.length && q.cursor - editions[0].end >= 7 * DAY) editions.shift();
          }
        }
        if (!aired && keep) unavailable.push({ channel: q.number, broadcastDate, id: e.id, target,
          reason: !activated ? 'Seasonal or special event has no matching recent eligible edition.' :
            !matchIndex.get(e.id)?.length ? 'No catalogue video matched this programme.' :
            !matchIndex.get(e.id).some(v => allowed.has(v)) ? 'Matching videos did not pass eligibility or Midnight Lock.' :
            replay ? 'No recent edition to repeat in this window.' :
            'No matching edition fits the window, repeat policy or required episode order.' });
      }
    }
    if (visibleFrom === firstDay) {
      for (const c of network.channels) {
        const end = opening(network, c.number, firstDay);
        out[c.number].unshift({ channel: c.number, broadcastDate: dateString(firstDay),
          start: time.at(firstDay, 0), end, id: null, kind: 'off_air', title: 'Off Air' });
      }
    }
    return { channels: out, unavailable, deferred, decisions, ledger, cursors,
      start: time.at(visibleFrom, 0), finish: time.at(firstDay + days * DAY, 0) };
  }

  return { compile, candidates, classifyUpload, classifyEvidence, cleared, supports, effectiveMatches, maxAgeHours, fresh, verifiedOriginalDate, seasonActive, isFootballHighlights, duration, eligible, plan, opening, DAY };
})();
if (typeof module !== 'undefined') module.exports = ApprovedNetwork;
