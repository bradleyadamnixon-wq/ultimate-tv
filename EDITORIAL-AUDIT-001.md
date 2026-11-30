# Editorial Audit 001

## Root causes and changes

- Parent blocks were indexed by literal video-to-programme IDs. The engine now also uses approved child membership, placement and source assignments, with explicit format checks for Quiz Time and transport blocks. The audit exposes these effective matches.
- Time Team Classics was defined both as a series and as a block. The block definition had overwritten the series rules. The merged definition now keeps the chronological rules and requires a verified ordinary episode of 20 to 75 minutes. A compilation cannot fill the appointment.
- Monday Night War treats a Nitro match and a full episode differently. Reliving the War requires an original air date matching the Nitro episode already selected in that block. Unknown dates are held. The catalogue publisher can now retain verified original broadcast and event dates. It does not infer them from upload timestamps.
- Fixed upload recency was both too strict and too permissive. The proposed freshness limits now apply at the actual scheduled start, including fallback reruns. Set `programmingFreshnessHours[programmeId]` in a register configuration to override a specific policy. A positive number sets an hourly limit and `false` explicitly disables it. The approved register file was left untouched. Previews and promotional videos are held out of normal selection. Sub-minute clips need an explicit short-form rule and individual review.
- The old scheduler could label a string of unscheduled archive rows as a completed block. Reruns now originate in commissioned airings. Ordinary archive filler is held to one airing per UK day, with scoped preferences for creator diversity. Explicit catch-up reservations remain available.
- Catalogue metadata is rechecked using the new rules. Sources with sequential or fixed archive programming now receive an extra historical page where available. Audit JSON reports the discovery date range, rolling inspection counts, eligibility and classification counts, and remaining historical pages for all 75 sources. Fields unavailable from earlier scans remain unknown. Current API responses can restore video titles that old cache entries dropped.

## Comparative replay

The actual 30 November device export was unavailable in the workspace. The supplied summary reports 765 catalogue videos, 94.1% coverage and 8 of 30 active commissioned slots fulfilled. The reproducible comparison below uses the earlier 7,393-row research export, identical inputs for both revisions, and the normal scheduler's research proxy mode. Actual playback eligibility and the audit device's exact shortlist cannot be established from that input. Proxy seasonal assumptions produce 31 active top-level reservations. For example, proxy mode permits a conditional block that may have been inactive on the device.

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
