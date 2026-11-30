const StationIdent = (() => {
  const storageKey = 'ultimate-tv-ident-audio-v1';
  const defaults = { enabled: true, extended: true, volume: 0.45 };
  let preferences = { ...defaults };
  try { preferences = { ...defaults, ...JSON.parse(localStorage.getItem(storageKey) || '{}') }; }
  catch {}
  let context, source, gain, active;
  let manifest = new Map();
  const buffers = new Map();

  async function load() {
    const response = await fetch('./ident-manifest.json');
    if (!response.ok) throw Error('Could not load the station ident manifest.');
    const data = await response.json();
    if (data.transitionSeconds !== 4) throw Error('Unexpected ident transition length.');
    manifest = new Map(data.stations.map(station => [station.id, station]));
  }

  function unlock() {
    if (!preferences.enabled || !navigator.userActivation?.isActive) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      context ||= new AudioContext();
      if (context.state !== 'running') context.resume().catch(() => {});
    } catch {}
  }

  function release() {
    if (!source) return;
    try { source.stop(); } catch {}
    source.disconnect();
    gain?.disconnect();
    source = null;
    gain = null;
  }

  function stop() {
    active = null;
    release();
  }

  function assetFor(spec) {
    return spec && manifest.get(spec.number)?.assets[spec.kind];
  }

  function bufferFor(asset) {
    if (!buffers.has(asset.file)) {
      const request = fetch('./' + asset.file).then(response => {
        if (!response.ok) throw Error('Ident soundtrack is unavailable.');
        return response.arrayBuffer();
      }).then(bytes => context.decodeAudioData(bytes)).catch(error => {
        buffers.delete(asset.file);
        throw error;
      });
      buffers.set(asset.file, request);
    }
    return buffers.get(asset.file);
  }

  async function play(spec) {
    const asset = assetFor(spec);
    if (!asset || !preferences.enabled || spec.kind === 'loop' && !preferences.extended ||
        !context || document.hidden) return;
    try {
      if (context.state !== 'running') {
        if (!navigator.userActivation?.isActive) return;
        await context.resume();
      }
      const buffer = await bufferFor(asset);
      if (active !== spec || document.hidden || !preferences.enabled ||
          spec.kind === 'loop' && !preferences.extended || context.state !== 'running') return;
      const now = Date.now();
      const elapsed = Math.max(0, (now - spec.start) / 1000);
      const remaining = (spec.end - now) / 1000;
      if (remaining <= 0 || spec.kind !== 'loop' && elapsed >= buffer.duration) return;
      release();
      source = context.createBufferSource();
      gain = context.createGain();
      source.buffer = buffer;
      source.loop = spec.kind === 'loop';
      gain.gain.value = preferences.volume;
      source.connect(gain).connect(context.destination);
      source.start(0, source.loop ? elapsed % buffer.duration : elapsed);
      source.stop(context.currentTime + remaining);
      source.onended = releaseIfCurrent(source);
    } catch {}
  }

  function releaseIfCurrent(node) {
    return () => {
      if (node === source) release();
    };
  }

  function preload(number, kind) {
    const asset = assetFor({ number, kind });
    if (asset && context && preferences.enabled) bufferFor(asset).catch(() => {});
  }

  function start(spec) {
    stop();
    if (!spec) return;
    active = spec;
    play(spec);
  }

  function update(field, value) {
    if (!Object.hasOwn(defaults, field)) return;
    preferences[field] = field === 'volume' ? Math.max(0, Math.min(1, Number(value))) : Boolean(value);
    try { localStorage.setItem(storageKey, JSON.stringify(preferences)); } catch {}
    if (gain && field === 'volume') gain.gain.value = preferences.volume;
    if (!preferences.enabled || !preferences.extended && active?.kind === 'loop') release();
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) release();
    else if (active?.kind === 'loop') play(active);
  });
  window.addEventListener('pagehide', stop);

  return { load, unlock, stop, start, preload, update, assetFor,
    station: number => manifest.get(number), preferences: () => ({ ...preferences }) };
})();
