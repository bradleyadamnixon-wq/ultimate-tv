# Ultimate TV v2.0

Ultimate TV is a static GitHub Pages PWA. The TV Guide schedules eight channels from the master programme configuration. **My channels** in the guide opens the personal v1.8 guide, and Channel Studio still manages those personal channels.

## Getting programmes on air

1. Use the existing YouTube Data API settings. A browser-restricted key stays in this browser's local storage.
2. Open **Programme Catalogue** and sync a creator or the network. Official public playlists can be listed by creator, and their item positions can be loaded page by page. You can also load a known video or event by its YouTube video ID.
3. Open each candidate on YouTube to verify the source, suitability, completeness and free UK playback. Classify the programme and explicitly approve it. Enter the same duplicate identity for different uploads of the same programme. Matching normalized titles are suggested during review.
4. For continuing series, load the official playlist and save the reviewed episode IDs in verified broadcast order for each season. Use the same series title for succeeding seasons. Select that series in Programme Director to dedicate a block to it. Episodes follow broadcast order and eligible aired episodes appear under **Verified series and catch-up**.
5. Use **Schedule Simulator** to check coverage. The fictional fixture option never enters the active schedule. Use **Programme Director** to edit and validate each day's blocks or import, export and reset programming.

On Sundays from the 09:00 block through Weekend Sports Review, Overtime Sports 1 prioritises reviewed Friday and Saturday football highlights. Saturday leads and fresh Friday highlights come before repeats. Set **Football match date** while reviewing each highlight. The original block selection covers shortages, and confirmed live events can still take over. A highlight can repeat after three hours.

The initial catalogue is empty. Until actual videos have been individually reviewed, the network displays scheduled blocks and intermissions. Approved sports events require current YouTube confirmation of a live start, public UK embeddability and a manual live classification. YouTube retains final control over playback and access.

## Development

Run `python3 -m http.server 8765` from the project directory, then open `http://localhost:8765/`. Run `node --test tests/broadcast-engine.test.cjs` for the dependency-free engine checks. See [release review](RELEASE-REVIEW.md) for the v1.8 audit, migration approach and validation status.

The browser checks are in `tests/browser-smoke.cjs` and `tests/browser-catalogue.cjs`. They use Playwright and a running local server. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use a system Chromium, or install Playwright’s Chromium. Set `ULTIMATE_TV_TEST_URL` to check a project subpath. The catalogue check intercepts YouTube and Data API traffic with fictional fixtures.

On Sundays at 09:00 UK time, Sports 1 runs **Premier League Highlights & Reaction** with reviewed Friday and Saturday uploads from Sky Sports Premier League. Set the match date and classify each upload as Highlights or Post-match analysis.
