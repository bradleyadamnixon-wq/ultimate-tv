# Ultimate TV approved network review

## Baseline and migration

The branch starts at `18768dd`. The v1.8 app uses a static GitHub Pages shell, an official YouTube IFrame player, an optional browser-stored API key and two local storage namespaces. The legacy app namespace holds subscriptions, history, saved items and preferences. The broadcast namespace holds the old catalogue, editorial settings, schedules and reminders. Before the change, the legacy engine, Overtime preview and resumable Research Export unit tests passed.

The seven-station guide now reads the v0.18 register. The legacy storage keys and their historical records are retained. A saved tuning selection for 402 maps to 401. The Programme Register contains both source IDs for the Points Guy and Time Team brands. The legacy engine remains available for its shared date helpers and earlier regression fixtures.

| File | Purpose |
| --- | --- |
| `programme-register.json` | Exact supplied v0.18 register |
| `approved-network.js` | Validates the register, classifies research candidates and builds the actual timeline |
| `broadcast-ui.js`, `app-v1.8.js` | Station migration, guide, ident, playback, local history and catalogue intake |
| `network-catalogue.json` | Shared, publishable catalogue and approved upload playlist IDs |
| `index.html`, `sw.js` | Static app wiring and offline shell |
| `tools/network-simulation.cjs`, `tools/publish-network-catalogue.cjs` | Research simulation and review-to-release workflow |
| `tests`, `NETWORK-SIMULATION.md` | Regression tests and seven-day results |

## Weekly targets and block reruns

The supplied weekly graphics and guide cover 30 November to 6 December 2026. All seven channels and 224 independent reservation IDs and target times agree with the programme register. The guide's simulated actual times and candidate runtimes are illustrative. The existing register supplies the weekly targets and the live catalogue determines the available editions.

A completed reservation records the lineup that actually aired. Its scheduled repeat can replay the full lineup in order. When gap filling runs short of fresh programming, it can also replay completed blocks and consecutive archive editions for the same station. A fallback block rerun waits at least two hours after the original and each edition reruns at most once per broadcast day. The full lineup must fit around the next protected slot. Each video is checked again for eligibility and simultaneous broadcasts. Sports 1 and 2 automatic reruns use recent material or archive programming. Reruns keep the normal ident transitions and do not advance episode counters.

## First-run bootstrap

The browser previously relied on an empty production catalogue and checked eligibility against a clock anchored by a simulation date. The published manifest contained zero cleared editions. The browser also treated the time metadata was checked as part of Midnight Lock, which prevented a verified Saturday upload discovered on Sunday from entering Sunday’s schedule.

An empty day now triggers an immediate scan with a connected API key, even when routine auto-refresh is off. It checks up to 50 recent uploads per registered source and revalidates up to 32 real research IDs per source against the official API. The manifest includes 839 seed IDs across 67 sources. All 75 sources still get a playlist scan. Seed IDs provide leads and have no approval status. The same-day exception applies only to rule-qualified editions checked on that UK date by bootstrap or maintenance and uploaded strictly before that date’s UK midnight. Restriction checks and manual review policies still apply. Schedule generation derives its start from UK civil dates and approved editions. The fixed 30 November date remains a simulation fixture only.

The scheduler saves the resulting plan, re-renders the guide and resolves tuning offsets from each actual scheduled start time. The maintenance cycle switches at 04:00 UK time while the app is open. The guide reports how many stations have any programming that day and gives slot-by-slot diagnostics. A fresh browser needs a usable YouTube Data API key to verify uploads.

The real acceptance test uses a fresh Chromium context, the actual YouTube API and official embeds. Run it during the common operating window with the key configured privately in the environment. It fails if a station lacks a programme at tune-in or its player never reports PLAYING.

```sh
node tests/browser-real-bootstrap.cjs
```

It requires `ULTIMATE_TV_TEST_URL`, `UTV_YOUTUBE_API_KEY` and optionally `PLAYWRIGHT_CHROMIUM_EXECUTABLE`. Playback acceptance is pending a usable API connection in the fresh test browser. Seed counts and mechanical tests do not demonstrate playback.

## Autonomous catalogue

The research export seeds the classification and historical investigation. It is not a video allowlist. The runtime register defines the commissioned formats, sources and slots. The published file supplies a shared seed and hand-reviewed exceptions. The previous browser workflow wrote new finds to a review list without a route into the schedule. The discovery path now admits strong rule matches directly into the local catalogue and sends uncertain suggested matches to **Settings → Programme Review**.

With automatic discovery enabled and a saved API key, the browser checks the latest 12 uploads per source once a UK day. The scan resumes from its checkpoint. It backfills one older page per group of three sources, rotates priorities across days and rechecks previously cleared editions by ID even after they fall off the latest page. A full scan normally uses at most 75 recent playlist requests, 25 archive requests and 50 video metadata batches. Automatic storage is bounded at 1,500 editions per browser, with the newest editions retained. A video that becomes unavailable or fails clearance is removed on recheck. Manual approvals remain local.

Clearance requires verified source identity, a processed public upload, embedding permission, a positive runtime, UK eligibility and no reported age restriction. Title and description checks hold likely Shorts, previews, watchalongs and other uncertain formats. A programme rule also needs a strong format match, such as NHL game highlights from NHL, game reviews from The Hockey Guy, an approved named series with episode markers, or an explicitly commissioned archive marathon. Metadata cannot prove playback or certify everything depicted in a video. Ambiguous numbering and less distinctive formats can still require review. Rule checks run for all 75 sources. Match precision and coverage have not been verified for every individual commissioned format.

The engine rebuilds the local schedule by UK broadcast day. It uses the Midnight Lock, preserves completed episode cursors, protects pending reservations during gap fill and gives NHL highlights priority before game reviews. Recent qualified tournament editions can activate The Hundred Tonight. Seasonal windows without sufficient evidence fall through to approved fallback programming or an ident. Events without a reliable trigger still use published activations. The TV Guide includes **Unfilled programme slots** for the selected station and day.

GitHub Pages runs this workflow in the browser. An installation needs occasional time open and connected to carry out discovery. Separate devices can have different local catalogues or review decisions. A continuously running shared catalogue, comprehensive external fixture calendars and exhaustive long-term archive validation are separate work.

## Shared catalogue workflow

Run the simulation with Node 20 or later. It creates the candidate catalogue, per-station timelines, strict and proxy metrics and an initial empty release file in an output directory. Keep the raw and classified research out of the public GitHub Pages branch.

```sh
node tools/network-simulation.cjs path/to/research.json path/to/preliminary-simulation.json /tmp/ultimate-tv-report
```

Use **Settings → Export network review candidates** to collect candidates found since the seed export. One automatic pass uses up to 100 API calls. Research Export and library sync share the key’s quota. Intake holds up to 500 recent candidates and stays local.

To publish, prepare an approvals JSON object with a `videos` array. Each approval needs the YouTube `id`, lowercase registered `handle`, `kind`, `matches` containing register IDs, `suitable: true`, `short: false` and a stable `identity` shared by equivalent editions. Optional `publicDescription` should be spoiler-safe. A verified sequential edition also needs `sequence: { "track": "classic", "run": "season-or-project-id", "position": 1, "verified": true }`. Use `current` for a current-season track. Rank from original season and episode information, original dates or verified playlist order when available. Keep gaps in the numbering visible. The publisher accepts whole-video marathon approvals via `marathonApproved: true` and explicit seasonal activations through a top-level `activeOccurrences` array with `id` and ISO `broadcastDate`.

```sh
node tools/publish-network-catalogue.cjs path/to/approvals.json network-catalogue.json
```

Supply `UTV_YOUTUBE_API_KEY` privately through the environment using a credential permitted for the publisher. The publisher fetches official video metadata in batches of 50 and reports editions removed or held because their metadata does not meet the release criteria. Recheck within the 30-day eligibility window. Check representative cleared items in the official player from a UK connection. Metadata status alone cannot verify playback across audience accounts and devices.

## Production readiness and remaining research

- The research includes 7,393 rows from all 75 sources. It contains publication times, runtimes, descriptions, embedding flags and reported regions. It omits video public status and age-restriction status, and supplies no individual suitability or edition approvals.
- The runtime catalogue currently has zero cleared editions. The app can display the seven stations, their idents and closedown, and the browser test tunes a fictional cleared item through a mocked player. A real programming release still needs verified, reviewed catalogue entries.
- Sports 1 and 2 have the largest coverage shortages. Prioritise recent official competition highlights and distinguish eligible event replays from analysis, previews and partial highlights. Gold needs individually cleared football, cricket and hockey archive editions as well as wrestling.
- For WCW, the full Nitro debut and the separate match excerpt are different editions. Verify official YouTube eligibility for the full episode and subsequent releases before commissioning. [Full Nitro debut](https://www.youtube.com/watch?v=QDMVmAvDOZI) · [Match excerpt](https://www.youtube.com/watch?v=d7pZLZ4Av9g)
- Use the Time Team publisher’s guide to cross-reference old broadcasts and new investigations. The Classics announcement describes selected seasons and regional availability. Verify individual upload order, UK eligibility and equivalence across the two official sources. [Publisher programme guide](https://www.timeteamdigital.com/watch) · [Classics availability](https://www.timeteamdigital.com/news/time-team-classics-now-in-australia)
- Confirm Jet Lag episode order from publisher material and then map each edition to a specific eligible YouTube upload. Verify independent Cities, Football Manager and Transport Fever project orders before running those slots. [Jet Lag publisher page](https://nebula.tv/jetlag)
- Cross-check AAA editions against WWE’s show archive. A listed event can have several highlight and full-event uploads with different runtimes and rights. [WWE AAA archive](https://www.wwe.com/shows/aaa/archive)
- Sequence numbers and equivalence between loosely titled editions require editorial verification. Automatic classification suggests matches and is kept outside the live schedule. Exact-time rare events, complete multi-video marathon packages and rescheduling deferred entries beyond their next approved reservation need further work. Whole-video marathons and registered conditional activations are supported.
- Clients using the same release compute the same station timeline. Offline clients can have an older release. A newer catalogue that removes a video can change a previously computed timeline. Shared immutable daily snapshots would be needed to preserve the same lineup even across those revisions. Browser history stores the station timeline locally for 30 days and retains legacy records.
- Video windows use full published runtimes. The official player can take additional time for buffering, ads or autoplay approval, so an individual viewer may miss part of a video at a station change. The baseline repository has no station music assets. This branch retains the existing controls and uses visual idents.
- Android-style portrait, landscape, desktop, app fullscreen and offline shell are covered by Chromium automation. Physical Android installation, UK playback with real videos and production quota monitoring still need verification.

## Review and deployment

Preview `dev/approved-network` over HTTP using `python -m http.server 8765` from the checkout. Review the static app, complete catalogue clearance, regenerate the report and re-run the browser checks against the approved catalogue before production review. After approval, merge through the repository’s normal GitHub Pages source branch. The service worker updates the shell and keeps an offline copy of the manifest. The existing production branch remains the rollback point until a reviewed release is merged.
