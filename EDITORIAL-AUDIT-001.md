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
