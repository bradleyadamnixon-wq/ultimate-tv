# Editorial Audit 001

## Root causes and changes

- Parent blocks were indexed by literal video-to-programme IDs. The engine now also uses approved child membership, placement and source assignments, with explicit format checks for Quiz Time and transport blocks. The audit exposes these effective matches.
- Time Team Classics was defined both as a series and as a block. The block definition had overwritten the series rules. The merged definition now keeps the chronological rules and requires a verified ordinary episode of 20 to 75 minutes. A compilation cannot fill the appointment.
- Monday Night War treats a Nitro match and a full episode differently. Reliving the War requires an original air date matching the Nitro episode already selected in that block. Unknown dates are held. The catalogue publisher can now retain verified original broadcast and event dates. It does not infer them from upload timestamps.
- Fixed upload recency was both too strict and too permissive. The proposed freshness limits now apply at the actual scheduled start, including fallback reruns. Set `programmingFreshnessHours[programmeId]` in a register configuration to override a specific policy. A positive number sets an hourly limit and `false` explicitly disables it. The approved register file was left untouched. Previews and promotional videos are held out of normal selection. Sub-minute clips need an explicit short-form rule and individual review.
- The old scheduler could label a string of unscheduled archive rows as a completed block. Reruns now originate in commissioned airings. Ordinary archive filler is held to one airing per UK day, with scoped preferences for creator diversity. Explicit catch-up reservations remain available.
- Catalogue metadata is rechecked using the new rules. Sources with sequential or fixed archive programming now receive an extra historical page where available. Audit JSON reports the discovery date range, rolling inspection counts, eligibility and classification counts, and remaining historical pages for all 75 sources. Fields unavailable from earlier scans remain unknown. Current API responses can restore video titles that old cache entries dropped.

## Comparative replay

The actual 30 November export reports 765 catalogue videos, 94.1% coverage and 8 of 30 active commissioned slots fulfilled. It contains 342 airings and 274 distinct video IDs. The separate device forensics report traces all 20 independent zero-candidate reservations. Its candidate counts are aggregate and the export includes only selected video IDs, so 491 catalogue IDs are absent from the timeline. The complete live candidate pool cannot be replayed from this file alone.

Quiz Time had zero reported matches despite 49 distinct videos which aired on the device also qualifying as research leads under the revised rules. A separate Simply Railway lead and a History in Minutes lead also cross-matched already aired IDs. The revised classifier returned no research leads for some remaining targets, including The Transport Hour, Simon Wilson’s World, Simulation Station and World at War. That is a limit of the current evidence and classification rules, rather than proof that those sources had no suitable uploads.

The Gold export scheduled `PORGX9kq_yM`, an 87m30s Nitro best-of compilation, followed by `SVzz03SfI_8`, a SuperBrawl VI review. Time Team Classics aired the four-hour compilation `yf_c1_1ErZU`. Detour logged 49 block rerun entries with zero commissioned fulfilments. The 50 sub-minute airings represented 42 video IDs, including 31 airings on The Chaos Room. All 51 missing title cells can be recovered via an exact video-ID join to the supplied research export.

The reproducible comparison below uses the earlier 7,393-row research export, identical inputs for both revisions, and the scheduler’s research proxy mode. Proxy seasonal assumptions produce 31 active top-level reservations. For example, proxy mode permits a conditional block that may have been inactive on the device.

| Station | Proxy fulfilled before → after | Proxy coverage before → after |
| --- | ---: | ---: |
| Sports 1 | 4 → 5 | 99.0% → 97.0% |
| Sports 2 | 2 → 2 | 99.7% → 98.4% |
| Gold | 1 → 0 | 95.2% → 91.7% |
| Detour TV | 0 → 1 | 99.3% → 94.7% |
| Save Point | 0 → 4 | 95.1% → 96.1% |
| The Chaos Room | 0 → 3 | 99.0% → 99.5% |
| Time Machine | 1 → 2 | 96.8% → 85.6% |
| **Network** | **8/31 → 17/31** | **97.9% → 95.0%** |

Sub-minute airings fell from 39 to zero in this replay. Gold's lower result reflects a format and continuity hold. Complete and independently verified Nitro/review pairs are still needed. Calendar-sensitive work should be reviewed against a fresh live export after revalidation.

Run the research comparison for a checkout with:

```sh
node tools/editorial-audit-replay.cjs path/to/research.json path/to/output.json 2026-11-30
```

## Follow-up before merge

**Denominator.** The 30 active device reservations exclude *The Hundred Tonight* at 18:00 on Sports 1, recorded as seasonally inactive. Research proxy mode activates conditional programming to explore potential coverage. It counted that slot as active in all three runs, and counted it as fulfilled in both revised runs. Excluding this one reservation from both numerator and denominator gives the device-aligned comparison below. The coverage column still describes the complete research replay.

| Research run | Raw fulfilled | Excluding The Hundred | Coverage | Block-rerun rows |
| --- | ---: | ---: | ---: | ---: |
| Before PR #14 | 8/31 | 8/30 | 97.9% | 29 |
| First revision | 17/31 | 16/30 | 95.0% | 17 |
| Follow-up revision | 23/31 | 22/30 | 96.6% | 13 |

The follow-up filled six of the 14 outstanding proxy reservations by recognising explicit hockey news, complete official individual wrestling matches, Geoff Marshall transport features, Simon Wilson main adventures, standalone Euro Truck Simulator 2 routes on the commissioned Monday theme, and approved wartime documentaries. The live timetable and source register did not change.

| Still outstanding | Evidence and next dependency |
| --- | --- |
| European Football After Hours | The block lacks a specific source or approved member list. The research replay found no distinct rule match for eligible analysis or interviews. Confirm approved edition links. |
| Cultaholic Breakfast | All 18 literal candidates fail the 48-hour recency window. Verify recent weekend news clips or discover new uploads. |
| Wrestle X Mumbai Classics | No reliable classic episode signal. Several source uploads are individual matches or announcements without classic programme identification. |
| Monday Night War | Still lacks a verified complete Nitro and corresponding review in playable chronological order. A broad parent title match cannot replace the pair. |
| Classic Travel Man | No verified full chronological edition in the retained sample. Several recent results are explicit excerpts or Shorts. |
| Classic Good or Rubbish | No verified named classic episode linked in the sample. The latest channel uploads are unrelated to that programme. |
| TryHards catch-up | Fifteen title candidates lack a prior airing in a one-day replay. The commissioned original is Thursdays at 20:00. A separate seven-day warm-up replay supplied that original, and Monday's repeat then aired at 14:00:04 UK. The real device still needs a recorded available original. |
| The Crystal Maze | 89 candidates fail episode order and four fail the programme rule. Episode runtimes and generic official descriptions do not establish era or original order. |

**Scheduling protections.** In addition to same-day reservation checks, gap filler now protects unaired candidates for the next UK day's flagship or sequential appointment. Eligible surplus can fill other windows when the scheduled slot has a safe substitute. Automatic reruns are limited to one per programme per day, yield to an upcoming commissioned edition or booked repeat, and avoid adding a third same-day showing after a catch-up or archive repeat. Intentional repeats and sequence cursors retain their prior behaviour. Tests cover a missing next episode, a protected tomorrow premiere, the Monday Nitro/review date gate, and a full explicitly booked rerun.

**Freshness and discovery.** Per-programme hourly freshness limits are in operation. A programme override can replace the default. The EPG and player show the original YouTube upload date and time to the second, localised to the UK, along with age at the scheduled time. The device catalogue export reports the retained discovery depth, date limits, last successful scan and historical-page availability for all 75 creators. The downloadable research CSV separately reports each creator's actual sampled range before this revision. Playback clearance and more pages cannot be inferred from the research CSV.

**Optional reproducible audit.** Download **Audit catalogue** and a schedule for the same revision from Schedule Audit. The catalogue export contains the retained candidate and rejection records, plus the ordered scheduler input, policy overrides and episode-history seed. Historical inspected IDs whose details have expired are marked accordingly. It includes no API key or unrelated viewing history. The replay utility checks the selected day against the companion schedule:

```sh
node tools/replay-audit-catalogue.cjs Ultimate-TV-Audit-Catalogue-2026-11-30.json Ultimate-TV-Schedule-2026-11-30.json
```

Use the matching engine revision. A seven-station browser fixture verifies generated video IDs and start times reproduce from the exported payload. Real device metrics still require a new export from the draft build against the device catalogue. Do not merge based only on the proxy figures.

## Pre-merge release checks

The 30 November–6 December run used the 7,393 research rows with the production seasonal gates. It verified all 236 register entries, complete video runtimes, Midnight Lock, no simultaneous duplicate IDs or identities, closedown boundaries and four-second scheduled idents. All seven *The Hundred Tonight* reservations were inactive. An in-season fixture verified that an explicitly dated tournament occurrence can still air. Tournament editions require an approved date even during research replay or gap fill.

| Station | Active weekly reservations fulfilled | Research airtime coverage |
| --- | ---: | ---: |
| Sports 1 | 14/44 | 83.2% |
| Sports 2 | 12/30 | 97.9% |
| Overtime Gold | 9/16 | 97.5% |
| Detour TV | 6/37 | 94.5% |
| Save Point | 16/38 | 95.8% |
| The Chaos Room | 19/30 | 99.5% |
| Time Machine | 9/22 | 92.1% |
| **Network** | **85/217** | **94.1%** |

On Monday, the release replay fulfilled **23/30** active slots. The previous eight outstanding slots break down as follows.

| Station | Monday shortfall under investigation | Classification |
| --- | --- | --- |
| Sports 1 | European Football After Hours | Matching gap. Register has no explicit source or member list and no candidate could be linked on available evidence. |
| Sports 2 | Cultaholic Breakfast | Matching gap fixed. The fresh official Survivor Series recap now matches. |
| Sports 2 | Wrestle X Mumbai Classics | Catalogue evidence shortage. No verified classic edition from the retained material. |
| Overtime Gold | Monday Night War | Catalogue verification shortage. No full Nitro episode and review with a verified matching original date. |
| Detour TV | Classic Travel Man | Catalogue verification shortage. No identified complete episode with verified chronological placement. |
| Detour TV | Classic Good or Rubbish | Catalogue evidence shortage. No verified named classic edition in the sample. |
| The Chaos Room | TryHards catch-up | Prior-airing dependency. The separate replay with seven days of history fills it after the Thursday original. |
| The Chaos Room | The Crystal Maze | Catalogue verification shortage. Suitable runtimes are present, but the source metadata does not establish the original episode order. |
| Save Point and Time Machine | None of the eight outstanding Monday slots | All their Monday active appointments are fulfilled in the release replay. |

Cultaholic had 100 uploads in the source research, from 10 September 19:00:10 UTC through 29 November 04:54:11 UTC. All 18 old matches failed the 48-hour window at Monday 06:00. The latest was 26 November 20:00:23 UTC, about 82 hours before broadcast. The 29 November 04:54:11 UTC Survivor Series recap was already discovered and was only about 25 hours old. Its failure was programme matching. Deeper history would not make those 18 matched items fresher. Aggregate device discovery telemetry will be available in Audit 002.

Browser fixtures verified first-run bootstrap at 03:59:45 UK, the fresh scan starting at 04:00 despite the earlier scan, and no subsequent duplicate scan. The station ident suite ran all seven stations through portrait, landscape, desktop and fullscreen, decoded the supplied tracks and checked channel switching and audio controls. The catalogue and schedule downloads reproduced all seven station timelines, including entry status and boundaries, using the same engine, register, input order, activation overrides and episode seed. These checks used controlled browser fixtures. The device's real catalogue and actual playback still require Audit 002.
