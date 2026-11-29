# Ultimate TV v2.0 release review

## v1.8 audit

| Area | Existing behaviour |
| --- | --- |
| App and hosting | Static HTML, CSS and scripts served at the GitHub Pages project path. Repository defaults have empty source and channel arrays. Personal subscriptions and channel definitions come from a browser-side import. |
| Browser data | `ultimate-tv-v1` holds sources, channel assignments, API key, preferences, video metadata, watchlist, playback history, reminders and legacy Channel Studio rules. `ultimate-tv-research-v1` holds cached research reports. Both are scoped to the hosting origin. |
| YouTube API | The existing browser key resolves creator handles, reads upload playlists and batches video details. Legacy live discovery uses Search API requests. |
| Metadata | v1.8 looks up public video metadata, caches it in local storage and expires cached videos and creator resolutions after roughly 30 days. |
| Scheduling | The old guide builds personal channels from eligible cached uploads using device-local civil days, saved daily plans and Channel Studio timing rules. |
| Playback | The official YouTube iframe and IFrame API handle native playlist progression, start offsets, history and player restrictions. |
| PWA | The service worker caches a static shell and falls back to it offline. YouTube playback and fresh API metadata require connectivity. |
| Migration | Keeping the same Pages origin preserves the existing keys and records. A localhost or alternate-host preview uses its own storage. |

## Development branch

The development branch starts at the working v1.8 release. The supplied master JSON and the Catalogue Lab's embedded master were equivalent. The engine reuses the Lab's London civil-time conversion, full-day validation, playlist-independent eligibility, interval scheduling and series cursor design. The supplied master was the baseline. The subsequent Sunday Premier League review block brings the timetable to **8 channels, 75 creators and 568 blocks**.

The broadcast catalogue, editorial decisions, verified seasons, timetable overrides and persisted schedule use the separate `ultimate-tv-broadcast-v2` key. The legacy browser data and guide remain available through the existing app. Scheduled viewing shares the original watchlist and playback history. The service worker precaches the master and v2 scripts.

The engine schedules the current UK date plus six further dates and extends the horizon at UK midnight. It preserves future slots through reloads and ordinary rollovers. A deliberate editorial or timetable change can regenerate future slots while an eligible programme already in progress retains its planned end. Live allocation temporarily overrides the two sports channels and leaves Gold in its archive schedule. Approved premieres can be scheduled when YouTube makes the video playable.

Current automatic discovery uses low-cost official upload playlists after the first network sync. It runs while the PWA is open and adds candidates to the review queue. Live polling checks already reviewed event IDs. Upload lists may omit upcoming streams, so event IDs can also be entered manually. The catalogue counts its own list calls against a browser-local 400-unit daily budget. Google's project-wide quota also includes requests from v1.8 and other clients.

## Validation

| Check | Status |
| --- | --- |
| Master roster and timing, all eight channels | Passed. 75 unique creator handles, 568 blocks and continuous empty-catalogue coverage. |
| Spring and autumn UK clock changes | Passed. 167-hour and 169-hour weeks, including missing and ambiguous local times. |
| Editorial approval and public playback checks | Passed with fixtures for missing approval, unavailable, regional, age, embedding, stale and non-VOD states. |
| Schedule duplication, programme length and shortages | Passed with fixtures for cross-distributor identity, no truncation and explicit intermission coverage. |
| Verified series and channel restrictions | Passed with fixtures for Jet Lag, episode order independent of watch history, Transformers overnight and Jake and Amir filler-only. |
| Live allocation | Passed with fixtures for first and second priority, duplicate event identity, completed events and distinction from premieres. |
| Persistence and legacy browser values | Passed in Chromium with a v1.8 storage fixture. |
| Guide, channel switching, Director validation and Simulator isolation | Passed in Chromium. |
| Portrait, landscape and desktop widths | Passed in Chromium responsive viewport checks. Physical Android verification is pending. |
| Catalogue, playlist and player wiring | Passed in Chromium with mocked official API and IFrame responses. Verified per-request unit accounting, independent approval, playlist positions, series registration and embed creation. |
| PWA offline shell | Passed in Chromium after service worker activation, including a same-origin v1.8 upgrade and offline guide at a GitHub Pages-style subpath. Physical Android install and updating an installed production copy are pending. |
| Real YouTube playback and authenticated quota | Pending. The workspace proxy rejected the real YouTube IFrame API request with HTTP 403, and test credentials were unavailable. |
| Individually reviewed real schedules | Pending. The master and Lab supply timetables, research and prototypes. They do not supply a reviewed real-video catalogue for all eight channels. |

Duplicate matching beyond normalized titles requires a shared editorial identity. The API can report public status, region and embedding metadata, but membership restrictions or playback changes can still surface in YouTube's player. Reminders and live checking run while the app is open. The review branch does not publish the upgrade to Pages.
