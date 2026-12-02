# Did You Hear That?

A haunted house for headphones that gets quieter every time you catch it. You walk out with a picture of how quietly each of your ears could still catch each pitch.

An entry for Kiroween 2026, Costume Contest category.

**Play:** https://hrhgit.github.io/did-you-hear-that/ (headphones, a desktop or phone browser, about 5 minutes)

## Why

Plenty of people wear headphones for hours a day and have never checked whether one ear has started to miss sounds. The usual way to find out is a row of beeps in a quiet room, and almost nobody does that for fun. This game is a first listen instead: a level search hidden inside a rhythm game in a haunted yard.

## How a visit goes

1. **Front door.** The music box theme plays. You check that left and right are the right way round and leave the system volume alone from then on.
2. **Roll call.** Five creatures live in the yard, one for each pitch: Thump, Murmur, Tink, Scritch and Squeak. Each makes its sound once, clearly, with the sides taking turns. This is practice, so you learn what each one sounds like.
3. **The counted room.** A soft beat keeps time while the creatures creep in to snuff Jack the jack-o'-lantern's candle. When you hear one, press the side it came from. A catch kicks it away and the next time it comes back quieter. A miss lets it bite Jack. Some turns have no sound at all, and a press then counts as a false alarm. Catches in a row build a combo. Counting lasts at most 3 minutes.
4. **Result.** As soon as counting ends, the yard becomes a chart of your listening estimates: your left and right ear at each of the five pitches, each with its likely range, next to a plain statement of what the picture can and cannot tell. If your two ears look far apart at a pitch, you can swap the headphones around and repeat that creature, to tell an ear difference from an earpiece difference.

Nothing leaves the browser. There are no accounts, no server and no analytics. You can save the picture as an image, and save the visit in the browser to compare with a later one.

## The spooky parts do the searching

The game is the test procedure, not a skin over it:

- **Getting quieter is the horror.** There are no jump scares. The tension comes from sounds fading toward the edge of what you can hear, and that fading is the threshold search.
- **The screen never gives a sound away.** Until you answer, nothing on screen shows when a sound plays or which side it is on. Creatures appear only after a turn is scored.
- **Turns with no sound** count false alarms, so random pressing is caught and flagged.
- **The beat** fixes when an answer counts, so a late press can be told from a fast one.
- **The swapped-headphone repeat** separates an ear from an earpiece.

## How the estimate works

Each creature is searched on each side. A catch brings it back quieter, and a miss or a slow answer brings it back louder. A joint model shares evidence across pitches and sides, so five pitches on two ears fit in 3 minutes. When time runs out before a side has settled, the game gives its best estimate from the answers so far, kept within the levels that side's answers allow. Left and right estimates at the same pitch are drawn toward each other, keeping half the difference, unless that side's own answers rule this out. A visit with too many presses on silent turns is marked unreliable.

## What it can and cannot tell you

Consumer headphones are not calibrated. The result compares only your left ear with your right ear at the same pitch, and this visit with a later one using the same headphones at the same volume. It is a self-check, not a diagnosis, and has not been checked against clinical equipment. It never compares you with other people.

## Built with Kiro

The `.kiro` directory holds what Kiro worked from:

- `steering/`: six always-on files for the product, structure, technology, audio defaults, wording and the hearing method. They hold the rules the code has to follow.
- `specs/`: 13 specs, each with requirements, a design and tasks. They run from the project scaffold through the threshold search and the visit flow to the result chart.
- `hooks/`: two save hooks. One checks the visitor-facing text against the banned words in `wording.md`. The other renders the changed ghost sound at two sample rates and checks its frequency band, fades, length and level.
- `settings/`: model defaults for the Kiro CLI.

Most specs list correctness properties. Each property has a fast-check test in `tests/properties/`: 82 property test files in all.

## Development

You need Node.js 26, the version in `.nvmrc`. With nvm, run `nvm use`. Then install the exact versions from the lockfile:

```sh
npm ci
npm run dev
```

| Command | Does |
|---|---|
| `npm run dev` | Local dev server |
| `npm run build` | Type-check and build to `dist/` |
| `npm test` | Unit and property tests, run once |
| `npm run test:e2e` | Playwright tests against a local build. Installs Chromium and builds first |
| `npm run lint` | ESLint and Prettier check |
| `npm run typecheck` | Type-check the browser code and the Node code |
| `npm run format` | Rewrite code and config files in Prettier style |
| `npm run render:sounds` | Render every ghost sound offline and write a spectrum report |
| `npm run check:copy` | Scan visitor-facing text for banned words |

On Linux, Playwright's Chromium may need system libraries. Install them once with:

```sh
npx playwright install-deps chromium
```

### Development visit logs

While the dev server runs, each visit writes a dated folder under `logs/visits/live/`. Read its numbered JSON files in order. They record the stage, every sound and silent turn, answers, outcomes, pauses and page errors. The published game sends no logs.

### Publishing

Every push runs `.github/workflows/ci.yml`. Pushes to `main` also run `.github/workflows/deploy.yml`, which repeats the checks and publishes `dist/` to GitHub Pages.

## Credits and licence

Code: MIT, see [LICENSE](LICENSE). The music box theme is CC0 from OpenGameArt; the images were made for this project. Sources are listed in [docs/licences.md](docs/licences.md).
