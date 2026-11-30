# Editorial Audit 002 release review

Both supplied device files are for 30 November 2026. The earlier schedule was prepared at 11:53:16.925 UTC at revision 1250. The later catalogue was exported at 11:53:28.993 UTC at revision 1344. The older implementation incremented the revision per approved or rechecked video while discovery was underway. Any guide render or export could then rebuild the schedule against only part of the day's scan.

## Verified device findings

Simply Railway had three later eligible matches, Simon Wilson's World had two and Infrastructurist City Builders had four. Every one was checked after the earlier schedule preparation. This proves a timing difference for those observed IDs. The exports cannot establish whether each ID first appeared then or whether some were existing metadata refreshed and reclassified during the scan. The earlier zero counts alone do not demonstrate broken parent matching.

The earlier schedule counted an individual MLW Fusion match as a completed commission. The later catalogue also contains official full episodes. The scheduler now requires the actual weekly format and retains sanctioned archives. The audit separately flags named blocks with less than 80% of their explicitly commissioned window populated. This threshold is an audit metric. It does not change the slot or require filler to reach it.

| Evidence | Commissioned coverage | Programmed airtime | Intermissions |
| --- | ---: | ---: | ---: |
| Actual earlier device schedule, revision 1250 | 11 complete under old metric | 84.6% | 940 min |
| Previous engine, replay using revision 1344 catalogue | 15 complete under old metric | 87.6% | 753 min |
| New engine, same revision 1344 catalogue | 10 complete + 5 partial | 88.0% | 730 min |

The two replays use the later catalogue's 778 scheduler inputs and original preparation settings. The replay does not add newly discovered uploads, replay the elapsed schedule before the later revision or prove what the device will now select. The same-input engine gain is 23 minutes less intermission. The larger difference against the device also reflects the expanded catalogue. Detour falls from 190 minutes to seven on the later inputs. The specific Sports 1 and Gold gaps persist in the replay. Sports 1 records 70 rotation or reservation rejections and 65 freshness rejections at its evening gap. Gold records four rotation or reservation rejections and one runtime rejection. These counts include repeat evaluations and cannot be treated as unique candidate totals.

## Preparation and audit

Discovery batches work on a separate IndexedDB checkpoint. The app continues serving the existing revision. It accounts for an individual source failure and keeps usable entries for that source. Credential or quota failures stop preparation without publishing a replacement. On success, one validated revision commits. Elapsed programmes and programmes already under way are locked to their existing timeline. User playback reports remain separate from generated rows.

Head discovery uses freshness-aware pagination with a bounded request budget and per-source continuation tokens. The app also follows historical uploads and fetches matching playlists from the official source when it has sequence or archive work. Playlist membership can locate videos but does not establish original episode order. Retained candidates and retained cleared videos are both checked again when matching rules change. A budget-limited or incomplete search does not establish catalogue exhaustion.

Use **TV Guide → Schedule Audit → Download Complete Audit** for Editorial Audit 003. Its schedule and catalogue are captured from one revision, including while a replacement is preparing. The counts distinguish discovered IDs, IDs with retained metadata, cleared entries, ordered scheduler inputs and inputs eligible at the selected cutoff. An ID with discarded metadata can remain in the discovery count without entering the scheduler. Playback observations are merged by recorded entry. Export replay with:

```sh
node tools/replay-audit-catalogue.cjs Ultimate-TV-Complete-Audit-2026-11-30.json
```

Browser tests held a 04:00 preparation mid-scan, exported the unchanged revision, then released it and verified a single publication with 75 source outcomes including one failure. Other checks covered elapsed history, seven-station replay, bootstrap, channel switching, idents and the new format rule. The programme register and all commissioned timings are unchanged.
