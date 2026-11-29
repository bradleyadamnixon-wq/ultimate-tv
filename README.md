# Ultimate TV v2.0

Ultimate TV is a static GitHub Pages PWA. The TV Guide schedules eight channels from the master programme configuration. **My channels** in the guide opens the personal v1.8 guide, and Channel Studio still manages those personal channels.

## Getting programmes on air

1. Use the existing YouTube Data API settings. A browser-restricted key stays in this browser's local storage.
2. Import subscriptions under **Sources**, then tap **Refresh**. The TV Guide uses eligible uploads from active subscriptions. For additional controls, open **Programme Catalogue** and sync a creator or the network. Official public playlists can be listed by creator, and their item positions can be loaded page by page. You can also load a known video or event by its YouTube video ID.
3. Catalogue review is optional for active subscription uploads. Use it to classify programmes, flag special events or exclude individual videos. Enter the same duplicate identity for different uploads of the same programme. Matching normalized titles are suggested during review.
4. For continuing series, load the official playlist and save the reviewed episode IDs in verified broadcast order for each season. Use the same series title for succeeding seasons. Select that series in Programme Director to dedicate a block to it. Episodes follow broadcast order and eligible aired episodes appear under **Verified series and catch-up**.
5. Use **Schedule Simulator** to check coverage. The fictional fixture option never enters the active schedule. Use **Programme Director** to edit and validate each day's blocks or import, export and reset programming.


The initial catalogue is empty. Until actual videos have been individually reviewed, the network displays scheduled blocks and intermissions. Approved sports events require current YouTube confirmation of a live start, public UK embeddability and a manual live classification. YouTube retains final control over playback and access.

## Development

Run `python3 -m http.server 8765` from the project directory, then open `http://localhost:8765/`. Run `node --test tests/broadcast-engine.test.cjs` for the dependency-free engine checks. See [release review](RELEASE-REVIEW.md) for the v1.8 audit, migration approach and validation status.

The browser checks are in `tests/browser-smoke.cjs` and `tests/browser-catalogue.cjs`. They use Playwright and a running local server. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use a system Chromium, or install Playwright’s Chromium. Set `ULTIMATE_TV_TEST_URL` to check a project subpath. The catalogue check intercepts YouTube and Data API traffic with fictional fixtures.


### Overtime daily schedule

Sports 1 and 2 close down from midnight until 06:00 London time. The browser checks yesterday’s official uploads when it prepares the daily lineup. Eligible previous-day uploads get first use. Archives and clearly labelled library repeats fill gaps. The schedule is stored locally once built. Programme Catalogue has editorial flags for flagship highlights and full AAA episodes. The schedule reserves a Monday 17:00–19:00 UK replay window for full AAA episodes published on Sunday UK time. AwayDays is excluded from the two daily sports lineups.

Run `node --test tests/broadcast-engine.test.cjs tests/overtime-preview.test.cjs` to exercise scheduling and guide transitions with fictional data. Run the local HTTP server described above and choose **TV Guide** or **Schedule Simulator** to inspect the preview. The daily build works from the web app while open and uses cached reviewed material when the upload check is unavailable.

To add reviewed material after the daily lineup has been set, open **Programme Catalogue → Update today’s sports guide**. This republishes the remaining schedule and keeps an eligible programme already in progress. The schedule update can run while the app is open. Playback still depends on YouTube and each video’s availability.
