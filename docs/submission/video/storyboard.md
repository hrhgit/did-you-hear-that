# Storyboard: Did You Hear That?

Kiroween 2026, Costume Contest. Video under 3 minutes, public on YouTube, English, no voiceover. Music and sound effects are made in code. The house's own sounds come from the game's synth code (`audio/game/`).

**One-line story:** Someone who wears headphones all day never checks whether one ear has started missing quiet sounds. In a haunted yard, every sound they catch comes back quieter, and three minutes later the yard shows how far each ear could still hear.

**Look:** The game's own painted night: moon, bare trees, the orange of Jack's candle, ink blue. Captions sit on a strip of old wood, like the sign at the front door. No glow-and-glass tech look.
**The thread:** Murmur's left side (1 kHz). Its level falls from −25 to −40 through the visit, two misses stop it, and the result puts it at −38.3 dB.
**Tempo:** 100 BPM, matching the game's own beat (`src/config/rhythm-config.ts`). One bar is 2.4 s, and the film is 56 bars, 134.4 s. Recorded footage is placed so the game's beats fall on the music's beats.
**Colour meanings:** candle orange is a catch, cold blue is a miss or a quieter level, bone white is text.

| Bars | Time | Picture | Sound | Data |
|---|---|---|---|---|
| 0–4 | 0:00 | Cold open: the counted room as played (room 13.72 s on) | the yard's beat, the creatures and chimes at their logged times | `room.mp4`, `visit-summary.json` |
| 4–8 | 0:09.6 | Drawn: headphones, a day going by, a row of beeps nobody answers | thin piano, the question unfinished | none |
| 8–12 | 0:19.2 | Title over the real front door, headphone check and rules | the one hit | `front-door.mp4`, `title.webp` |
| 12–16 | 0:28.8 | Roll call, each card labelled with its pitch | marimba, a pop per label | `roll-call.mp4`, results |
| 16–28 | 0:38.4 | The room at 1×: catches getting quieter, misses biting Jack, silent turns | beat under the game's sounds; thins for the silent turns | `room.mp4` at 24.52, 43.72, 121.72 s |
| 28–34 | 1:07.2 | Murmur's left side drawn from the log, settling at its estimate | fullest; a note per turn, the motif whole | `visit-summary.json` |
| 34–42 | 1:21.6 | Result as recorded, then zoom with white marks at the listener's true thresholds | F major, the motif answered | `result.mp4`, `result.png`, `listener.json` |
| 42–46 | 1:40.8 | What the picture can and cannot tell | piano alone | `result-limits.png` |
| 46–52 | 1:50.4 | Built with Kiro: counts from the repo; 2.2% / 2.3% / 18.7% unflagged wrong | counting pulse | `.kiro/`, `docs/experiments/spec-vs-no-spec.md` |
| 52–56 | 2:04.8 | Name, play URL | the motif in F major | README |

The captions and on-screen notes are in `stage/film.js`, the single source.
