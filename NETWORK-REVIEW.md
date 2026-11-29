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

## In-app review

Open **TV Guide → Review programmes**, or **Settings → Programme Review**. **Find programmes** checks up to 12 recent uploads from each of the 75 registered sources, including uploads covered by the seed research. It takes up to 100 YouTube API calls before errors or missing playlists, and uses your saved key. The queue shows candidates that pass metadata checks and have supported programme matches. Open the official YouTube link to watch an item, check its suitability and match, then select **Approve**. Approved items are stored in this browser and can air when an eligible slot comes up from the following UK broadcast day. **Skip** hides a candidate for 29 days. Sequential, conditional and marathon approvals still use the shared publisher.

## Shared catalogue workflow

Run the simulation with Node 20 or later. It creates the candidate catalogue, per-station timelines, strict and proxy metrics and an initial empty release file in an output directory. Keep the raw and classified research out of the public GitHub Pages branch.

```sh
node tools/network-simulation.cjs path/to/research.json path/to/preliminary-simulation.json /tmp/ultimate-tv-report
```

Use **Settings → Export network review candidates** to collect candidates found since the seed export. The app checks up to three uploads playlists at a time while open with automatic discovery enabled. A full pass takes about six hours of continuous availability and uses 75 playlist calls plus up to 50 batched video calls, for a maximum of 125 one-unit calls per full 75-source pass. Requests and user-initiated research or library sync share the key's quota. Intake holds up to 500 recent candidates and stays local.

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
