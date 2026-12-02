---
inclusion: fileMatch
fileMatchPattern: ["src/engine/**", "src/session/**", "src/config/**", "tests/**", ".kiro/specs/**"]
---

# Hearing method

Background for anyone changing the threshold search. It records what the method is, where each rule comes from and which numbers are design choices that still need tuning on real headphones.

## The search

The public game uses `joint-v1`. It keeps a shared estimate for all five pitches and both sides under the same calibration. Each scored sound updates only its played position directly. Nearby pitches and the other ear at the same pitch share more information, while distant pitches can also move. Independent variation at each position allows an isolated difference. Recalibration and the swapped repeat start a fresh model.

The four possible observations are a timely correct side, a late correct side, a wrong direction, and no response. Silent trials estimate the visitor’s probability of pressing each side without a sound. The controller ranks each available side and level by the expected reduction in uncertainty across open positions per unit of playing time. A plausible left/right difference raises the value of a same-level comparison. Only a position’s own confirmed boundary or repeated local responses can finish its search. Earlier search versions keep their recorded results and rules. Details and validation targets are in `docs/adaptive-listening-plan.md`.

## Practice

Each room run begins with practice, a round to learn how to answer. In the one room this is the roll call: every pitch of the run in turn plays its own sound once, alternating left and right (`left`, `right`, `left`, `right`, `left`), and the visitor names the side, as in the search; a single-room run plays left and then right. When sides were left unheard, the visitor is told once for the whole round. Practice has no no-sound trials and counts for nothing. Written in on 2026-11-16 in a lighter form than `.kiro/specs/audible-start/design.md` drew; the differences are listed at the top of that spec's `tasks.md`.

- Each ear's practice begins at the anchor, or at the room's top where that is lower. After a practice sound the visitor does not catch on its side, the next one for that ear is one upward step louder, up to the room's top.
- An ear's practice ends at its first catch, or unheard after 2 practice sounds. When an ear ended unheard, the visitor is told what to check and may hear that ear's practice again or go on.
- Going on starts the counting as usual. A side that cannot hear the room will show as louder than the room can play.
- Practice answers stay out of the level search. The joint search chooses each first sound from the playable levels up to the starting level in the table below.
- Practice sounds are logged as practice. They are not part of the threshold, the catch counts, the false alarm rate, the missed-sound replay or the picture.
- The swapped repeat has no practice.

## Level scale

All levels are in decibels relative to the visit’s reference level. The public visit uses a fixed output setting, and the visitor keeps the device volume unchanged during the test. Zero is the reference level used for the headphone check, matched by RMS. Negative numbers are quieter. The development listening page still supports calibration against music or hiss.

The anchor is a rough reference and nothing more. It is what this visitor finds comfortable on these headphones at this volume, so it differs between people and says nothing about how well anyone hears. Visits whose anchors were set in different ways (rubbed hands before 2026-11-16, the music, the hiss) are never compared. Never convert a level on this scale to dB SPL or dB HL in visitor-facing output.

## No-sound trials

A share of trials play nothing. A response on such a trial is a false alarm.

- The share and the spacing are random within limits set in `src/config`, so the visitor cannot learn the pattern.
- The false alarm rate is reported with the result.
- Above the limit set in `src/config`, the result for that visit is marked unreliable and the visitor is invited to repeat it.

## The rhythm game

The rooms are played as a rhythm game (decided by the owner on 2026-11-18, replacing the lantern of 2026-11-16). The adaptive search uses the catch timing grade as evidence about how clearly the sound was heard.

- A soft beat with a small plucked tune (`rhythmConfig`, 100 BPM, every note below 500 Hz) plays in both ears while a room runs, and stops on every pause and stop. Every trial, sound or silence, is presented on an off-beat, half way between two beats, after its usual gap. The response window is measured from the sound's start.
- Each turn is cued alike on both sides before its off-beat, whether it has a sound or not, and never says its side.
- A scored turn is judged: a catch Perfect, Great or Good by its time to answer, a miss, the wrong side, a kick at a turn with no sound (trick) or a silent turn left alone (steady). Catches and steady turns build a combo; anything else breaks it, as does an answer between turns. Points and Jack's flame follow the judgements; a flame that goes out is lit again and the room goes on. The timing grade affects the estimate and the next probe.
- The practice and the swapped repeat keep no score.

### Timing offset and easy turns (headphone-traits, 2026-11-25)

- **Timing offset.** Wireless headphones play late, and the browser's reported latency misses most of it. One tracker per visit estimates the extra delay from loud catches (at −20 dB and up) against the roll call's catches, and moves the offset at most 40 ms at a time, from 0 to 300 ms. The offset lengthens the window, shifts the cue later and is taken off the answer time before grading, so a late pair grades as fairly as a quick one. Each scored turn logs the offset it was judged with.
- **Easy turns.** When three of the last four counted sounds were missed, the next turn may be an easy one: another creature's sound, on the beat, 15 dB above its last catch on that ear. It counts for the rhythm, never for a search, comes at least five turns apart and makes at most 15% of the turns, so the visitor is not left for long among sounds they cannot hear.

## When a search cannot finish honestly

A search must always end within the trial limit and within the room's time limit. It ends in one of these states:

- **found**: a level estimated from the recorded responses
- **better than floor**: show the level actually caught at the lower limit of this visit. The adaptive search confirms a clear catch at that level on another turn. Older visits use their recorded lower limit.
- **worse than cap**: the visitor did not catch the loudest sound the product is allowed to play. Report that plainly and no number
- **unreliable**: the trial limit or the room's time limit was reached, or responses were inconsistent, or the false alarm rate was too high

The joint search (`joint-v1`, the shipped one) does not end unreliable for the trial limit, the room's time limit or an unconfirmed side (decided by the owner on 2026-12-01, with the counting held to 3 minutes: the result need not be exact, only plausible). A side still open then ends with its best estimate: the listening field's centre, kept between the loudest miss below its quietest catch (or the floor) and that catch (or, with no catch, between its loudest miss and the cap). A side whose misses reach the cap with no catch ends worse than cap. A false alarm rate above the visit limit still marks every side unreliable. The per-room limit does not apply to joint-v1 rooms: each sees only two or three no-sound trials, so one stray press would mark a whole pitch unreliable (decided by the owner on 2026-12-02).

When both sides of a pitch end with a level, the joint search draws them toward each other, keeping half of their difference (`jointListeningConfig.sideDifferenceKeptFraction`), and holds each side inside the levels its own answers allow (decided by the owner on 2026-12-01, so that the two sides do not look far apart by chance). A difference the answers insist on is kept, though smaller than measured; one that noise alone made shrinks. In simulation, a visitor with equal ears showed a difference of 10 dB or more at 25 % of pitches before and 10 % after; a true 20 dB difference is now shown at about 10 dB at the median.

An estimate is only presented as a threshold in the first state.

## Left and right difference and the swapped repeat

When the thresholds for the two ears on one floor differ by at least the limit in `src/config` (initially 15 dB), the visitor is asked to swap the headphones and repeat that room.

- If the quieter side follows the ear, the difference is attributed to the ears.
- If the quieter side follows the earpiece, the difference is attributed to the headphones.
- Anything else is reported as unclear.

The 15 dB figure is a starting value. Its clinical source has not been checked.

## Known limits to keep in mind

- Ghost sounds are narrow bands of noise or tone clusters, not pure tones. Whether they give the same thresholds as pure tones is not established.
- Public visits use the fixed reference and test down to −40 dB relative to it. Wireless headphones can soften or cut very quiet sounds. The result names the limit of the visit. The listening tool still calculates a matched calibration’s floor from its 84 dB below full scale digital reference.
- Bluetooth headphones also play later than wired ones. The response window is not lengthened by the output latency the browser reports, so a slow answer on such headphones may be scored as a miss.
- In the one room the pitches take turns, so a quiet sound of one pitch may follow a louder sound of another on the same ear. Whether that changes how readily a quiet sound is caught, and so the thresholds, has not been checked against the pitches one after another.
- The chase shows a missed sound after it is scored, and costs a light for every answer. Both may change how readily a visitor answers, and so the thresholds and the false alarm rate. Neither has been checked against a plain run of the same search.
- Fear may affect thresholds. The research is thin and mixed. The product avoids startle and uses no-sound trials to detect guessing.
- The digits-in-noise door uses home-made speech material with no reference data. Its outcome is part of the game and is never reported as a measurement.

## Initial values

Every number below lives in `src/config` and is expected to change after listening tests.

| Quantity | Initial value |
|---|---|
| Downward step | The joint search compares whole-dB levels within the position’s open range. |
| Upward step when seeking the first catch | A miss raises the lower end of the next search by 5 dB, up to the cap. |
| Practice: first level | the anchor |
| Practice: after a practice sound not caught | one upward step louder, up to the room's top |
| Practice sounds for one ear before the visitor is told | 2 |
| Loudest first probe | 10 dB below the anchor, or the playable floor if higher |
| Loudest allowed level | 5 dB above the anchor. Lowered from 15 dB on 2026-11-16: the anchor is now a comfortable music volume, likely louder than rubbed hands, and the lower cap keeps the loudest sound no louder at the ear than before |
| Quietest playable level | Public preset: −40 dB relative to the reference. Matched calibrations: the higher of −70 dB and the level giving an RMS of −84 dB relative to full scale. |
| Response window after a sound starts | 1.6 s. Shortened from 1.8 s to compress playtime while staying above the longest sound |
| Gap between trials | random, 0.6 to 1.1 s. Shortened from 0.8 to 1.6 s to compress playtime |
| Share of no-sound trials | 10 to 20 percent (search probability 14 percent) |
| False alarm rate that marks a room unreliable, applied to each room (not to joint-v1 rooms) | above 30 percent |
| False alarm rate over a whole visit that marks the visit unreliable | above 20 percent |
| Trial limit per ear per room | 20 |
| Time limit of the counting in the room | 3 minutes from the start of counting. Practice, rests and pauses are excluded. At the limit the room closes immediately, discards any unfinished trial, and ends each search still open: the joint search with its best estimate (owner, 2026-12-01), the older searches as unreliable with the trial limit's reason. The result opens automatically |
| Left and right difference that triggers the swapped repeat | 15 dB |
| Rooms | 500 Hz, 1 kHz, 2 kHz, 4 kHz, 8 kHz (one visit only; the shorter visit of three rooms was dropped on 2026-11-20) |
