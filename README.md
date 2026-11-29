# Ultimate TV v2.0

Ultimate TV is a static GitHub Pages PWA. The TV Guide schedules eight channels from the master programme configuration.

## Getting programmes on air

1. Connect your browser-restricted YouTube Data API key in **Settings**.
2. Import your subscriptions under **Sources**, then tap **Refresh**.
3. Open **TV Guide** to see what is on now and up next. Select **Tune in** to watch or select a channel and day in the seven-day guide.

## Development

Run `python3 -m http.server 8765` from the project directory, then open `http://localhost:8765/`. Run `node --test tests/broadcast-engine.test.cjs` for the dependency-free engine checks. See [release review](RELEASE-REVIEW.md) for the v1.8 audit, migration approach and validation status.

The browser checks are in `tests/browser-smoke.cjs` and `tests/browser-overtime.cjs`. They use Playwright and a running local server. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to use a system Chromium, or install Playwright’s Chromium. Set `ULTIMATE_TV_TEST_URL` to check a project subpath. The Overtime check intercepts YouTube and Data API traffic with fictional fixtures.


### Overtime daily schedule

Sports 1 and 2 close down from midnight until 06:00 London time. The browser checks yesterday’s official uploads when it prepares the daily lineup. Eligible previous-day uploads get first use. Archives and clearly labelled library repeats fill gaps. The schedule is stored locally once built. Previously saved editorial flags still apply. The schedule reserves a Monday 17:00–19:00 UK replay window for full AAA episodes published on Sunday UK time. AwayDays is excluded from the two daily sports lineups.

Run `node --test tests/broadcast-engine.test.cjs tests/overtime-preview.test.cjs` to exercise scheduling and guide transitions with fictional data. Run the local HTTP server described above to inspect the TV Guide. The daily build works from the web app while open and uses cached reviewed material when the upload check is unavailable.
