# Devpost submission draft

Draft text for the Kiroween 2026 submission form. Lines marked **[CONFIRM]** are facts only the owner can check. Fix or delete them before pasting.

- **Category:** Costume Contest
- **Bonus categories:** [CONFIRM] Social Blitz and the blog prize, if the post and the blog go up before 4 Dec 2026 14:00 PT
- **App:** https://hrhgit.github.io/did-you-hear-that/
- **Code:** https://github.com/hrhgit/did-you-hear-that
- **Video:** [CONFIRM] YouTube link, public, under 3 minutes

---

## Inspiration

Plenty of people spend hours a day with headphones on, and almost none of them have checked whether one ear has started to miss quiet sounds. The usual way to find out is a row of beeps in a silent booth, and nobody does that for fun. We wanted a self-check that people would actually take, and that would also work as a Kiroween costume: a haunted house where the scare is that sounds keep getting quieter.

## What it does

*Did You Hear That?* is a five-minute game that runs in the browser with any pair of headphones.

- **Front door.** A music box theme plays while you check that left and right aren't swapped. From then on you leave the volume alone.
- **Roll call.** Five creatures live in a moonlit yard, one for each pitch: Thump, Murmur, Tink, Scritch and Squeak. Each one makes its sound clearly, alternating sides, so you learn what to listen for. This part counts for nothing.
- **The counted room.** A soft beat keeps time while the creatures creep in to snuff the candle of Jack, a jack-o'-lantern. When you hear one, press the side it came from. A catch kicks it away, and the next time it comes back quieter. A miss lets it bite Jack. Some turns have no sound at all. Catches in a row build a combo. The room closes after at most 3 minutes.
- **Last door.** A voice reads three digits in noise and you type them.
- **Result.** The yard comes back as a chart. Each creature has a lane, and light reaches left and right as far as each ear could still catch that pitch. If your ears look far apart at one pitch, you can swap the headphones around and repeat that creature. That tells an ear difference from an earpiece difference.

Nothing leaves the browser: there are no accounts, no server and no analytics. You can save the chart as an image, and keep the visit in the browser to compare with a later one.

## Why the costume is the function

The Costume Contest asks for spooky design elements that improve the app's function. Here, every spooky element is part of the level search:

- **The scare is the fading.** There are no jump scares. The tension comes from sounds sinking toward the edge of what you can hear, and that sinking *is* the threshold search.
- **The house never gives a sound away.** Until you answer, nothing on screen shows when a sound plays or which side it is on. A creature only appears after the turn is scored, so the visuals never help you guess.
- **Empty turns catch guessing.** Turns with no sound count false alarms. A visit with too many presses on empty turns is marked unreliable instead of drawn as if it meant something.
- **The beat sets the answer window.** Every turn lands between beats, so a quick catch and a late one can be told apart.
- **Jack's candle and the combo keep you paying attention** through three minutes of increasingly quiet sounds, which is the hard part of any listening game.

## How we built it

- **Plain TypeScript and Vite, no framework.** Canvas draws the yard and the creatures. All the house's sounds are made in code, and Web Audio plays them through one output stage. That stage keeps the unused channel at exact digital zero, puts a fade on every sound and holds a ceiling 12 dB below full scale.
- **A pure search engine.** `src/engine` has no audio, no DOM and no clock. A joint model shares evidence across the five pitches and both ears, so ten searches fit in three minutes. When time runs out it gives its best estimate from the answers so far, kept inside what that side's answers allow. It draws the two ears' estimates at the same pitch toward each other, keeping half the difference, unless one side's own answers rule that out.
- **A robot listener.** Simulated listeners with known thresholds play thousands of visits. They let us check accuracy, visit length and the time limit before a person ever sits down.
- **Tests:** 82 property-based test files using fast-check, unit tests, and Playwright end-to-end tests that play full visits in a real browser. CI runs all of them before every deploy to GitHub Pages.

## Challenges we ran into

- **Uncalibrated headphones.** Consumer headphones differ at every pitch, so the result cannot say "your hearing is X". We cut the claims down to the two comparisons that hold up: left ear against right ear at the same pitch, and you now against you later with the same headphones. The swapped-headphone repeat exists to check the first one.
- **Fitting ten searches into three minutes.** Separate staircases for each pitch and ear ran out of time. The joint model, which lets one answer inform nearby pitches and the other ear, fixed that.
- **Keeping the screen honest.** A rhythm game wants to show things on the beat. A level search must not reveal anything before you answer. The rule that nothing shows until a turn is scored shaped the whole animation system.

## Accomplishments that we're proud of

- A first listen that feels like a game, where the spooky theme is doing real work.
- We ran a spec against a plain prompt on the core search, measured both, and kept the numbers in the repo (see below).
- The result never claims more than the data supports. It uses no medical words and compares you with nobody.

## What we learned

Writing the rules down first made a large difference: the rules for what the house may claim, which words it may use, and what the screen may show before an answer. Once those lived in steering files, every later change, by us or by the agent, was held to them.

## What's next for Did You Hear That?

- Checking with people, not just simulated listeners, how stable a visit is when repeated.
- More rooms, with more pitches per visit, for people who want a longer check.
- A shareable comparison between two visits on the same headphones.

---

## How we used Kiro

### Kiro CLI

The project was built with the Kiro CLI. `.kiro/settings/cli.json` sets the effort level for each model: high for Claude Opus 5.5 and max for Claude Haiku 5.5. Some runs were headless (`kiro-cli chat --no-interactive`), so tasks and hook demonstrations could be scripted and their output kept. [CONFIRM] Did you also use the Kiro IDE or Kiro Web anywhere? If so, say where and how it differed.

### Spec-driven development

`.kiro/specs/` holds 13 specs, each with requirements, design and tasks. They cover the project scaffold, the threshold search, the ghost sounds, audio output, the visit flow, the result page and chart, missed-sound replay, the swapped repeat, the audible start, the headphone traits and the finer level estimate. Each spec started from a short brief in `docs/briefs/`. A design lists its decisions (D1, D2, …) and its correctness properties (CP1, CP2, …). Each task names the requirements it meets and the checks it must pass before its commit.

**Spec against plain prompts, measured.** For the threshold search we built three versions from the same goal and ran all three against the same simulated listeners and checks. The full write-up is in `docs/experiments/spec-vs-no-spec.md`:

- the **spec version** (requirements, design, tasks);
- a **no-spec version**, from Kiro in plain chat with the steering files and brief available;
- a **bare-prompt version**, from the same one-line prompt in an empty folder.

| Brief property | Spec | No spec | Bare prompt |
|---|---|---|---|
| Accurate or flagged | 1 of 100 listener sets under the limit | holds | 74 of 100 under the limit |
| Ends within the trial limit | holds | holds | holds |
| Levels in range, rises by one step at most | holds | holds | does not hold |
| Empty turns in range, unpredictable | holds | does not hold: never opens with an empty turn | does not hold |
| Same seed, same trials | holds | holds | holds |

Across 3,000 simulated listeners, the bare-prompt version gave a wrong, unflagged answer for 18.7% of ears. The spec version did so for 2.2%. The no-spec version came close on accuracy because it had read the steering files and the brief. It still made empty turns predictable, a flaw the spec's design had named in advance. The write-up also states the limits: simulated listeners only, one run of each prompt, and only the spec version was tuned against these checks.

### Steering

There are six steering files in `.kiro/steering/`, all with `inclusion: always`:

- `product.md`: what the house does, and what it may and may not claim.
- `hearing-method.md`: the search rules and every number in them.
- `wording.md`: words that never appear in the game, such as normal, loss, diagnosis or score, and the rule against comparing a visitor with other people.
- `audio-safety.md`, `structure.md` and `tech.md`.

The strategy that helped most was putting the product's *limits* into steering, not just its features. In one headless run we asked the agent to remove a sound's fade-in. It read the file, quoted the audio rule that every sound fades in, and declined to make the change. That run is recorded in `docs/experiments/hook-catches.md`. [CONFIRM] The owner later loosened the audio rules (17 Nov), and `audio-safety.md` now says so.

### Agent hooks

There are two hooks in `.kiro/hooks/`, both triggered on `PostFileSave`:

- **Copy check on copy save.** Saving any file in `src/copy/` runs `npm run check:copy`, which checks every string the visitor can read against the banned words in `wording.md`.
- **Render check on synthesis save.** Saving a sound's synthesis code or its config renders that ghost sound at 44.1 kHz and 48 kHz. It checks the frequency band, fades, length and level, and reports any rule broken.

We tested the render hook on purpose: a headless Kiro CLI session moved a sound out of its frequency band, and the hook fired and exited with an error. One finding: in headless runs the hook's output did not reach the agent, though the hook ran. We wrote that down in `docs/experiments/hook-catches.md` rather than claim more than we saw.

### Property-based testing

Most specs list correctness properties, and each has a fast-check test in `tests/properties/`. There are 82 property test files. Several found counterexamples, and every one is kept as a named regression test with its seed, so it replays without fast-check. Examples:

- The search found a level one step too loud while a quieter level could still have met the rule. A unit test with hand-picked thresholds would not have caught this.
- A "continue" pressed during a pause was acted on after a later resume had already ended that pause.
- Two identical saved logs compared as different, because one held `-0`, which a JSON copy writes as `0`.

The rule in every tasks file: when a property finds a counterexample, commit it first as a failing regression test, then fix it in a separate commit.

### MCP, custom agents and powers

[CONFIRM] There is no `.kiro/agents/` directory and no MCP server in the settings. If none were used, say so plainly. Don't list features that weren't used.

### Other tools

[CONFIRM] Some late changes were made with Claude Code, about 17 of 274 commits. The painted images were made with the image generator in Codex (see `docs/licences.md`). Say how much of the work was done outside Kiro.
