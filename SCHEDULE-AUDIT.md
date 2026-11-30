# Daily schedule audit

Open **TV Guide → Schedule Audit → Download Schedule**. Choose today, tomorrow, the next seven days or a locally recorded past date. Select all seven stations or one station and choose JSON, CSV or standalone HTML. The JSON includes the programme register version, engine revision, UK Midnight Lock, channel coverage, generated entries, observed player events and every commissioned reservation, including unfilled and nested reservations.

## How to read the record

- Generated start and end times come from the broadcast engine. Observations come from official player events on this device. An empty observation means the app did not record the event. A planned airing does not establish that anyone watched it or that YouTube accepted playback.
- The app stores the original snapshot, current snapshot and up to 12 intervening revisions per date in IndexedDB. History begins when this version runs on the device. It does not recreate previous days from current data. The historical final recorded timeline combines the portions of stored revisions effective when each planned entry started. Earlier revisions outside the retention limit may leave gaps in that reconstruction.
- Tomorrow and the rest of the forward window are provisional. Summaries describe the selected generated snapshot. The historical reconstruction is included separately in JSON.
- Fulfilment uses active top-level reservations. Nested items are exported individually, and seasonal inactivity is excluded from the denominator. Target hours without an explicit end are estimated to the next top-level reservation or closedown.
- Rejection counts count scheduler checks, including reevaluations. Candidate metadata categories can overlap. An alternative video ID is only distinguishable when the register specifies an expected edition. A potential overlap from an earlier rolling programme is not automatically treated as a replacement.
- The export does not contain API keys, preferences or unrelated viewing history. The local catalogue may lack titles for older entries whose metadata is no longer cached. Unknown fields remain null.
