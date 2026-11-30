# Station ident production review

The station ident player reads the supplied v1.0 manifest and uses the schedule's existing ident and closedown rows. The soundtrack starts at the elapsed point in the existing window and stops by its end. Extended music uses a decoded Web Audio loop. The full ident plays once when a tuned station enters closedown, with enough room in the timeline. Opening an already off-air station starts in silence.

The seven stations keep their existing logos and colours. Extended screens include the next programme, UK time, countdown and later programmes. Sports thumbnails respect the saved spoiler preference. Music, extended music and volume are saved in this browser. Playback can begin after a user gesture. Hidden pages and programme changes stop the soundtrack. Previously fetched audio can be served offline. The scheduling engine, source catalogue, programme register and discovery rules are unchanged.

## Local preview

Extract the pack's MP3s into the repository's local `audio/` folder and serve the checkout over HTTP. Open **Settings → Station idents** to preview the sting, intermission loop or full ident. The audio folder is ignored by Git while rights are unresolved.

The pack states that source ownership and redistribution rights are unverified. Obtain rights confirmation for all six source tracks and their 21 prepared edits before adding any audio to a public repository or public preview. Sports 2 and Gold use different edits of the same supplied source. Review the actual musical cuts and loop seams by ear, including on Android, before release.
