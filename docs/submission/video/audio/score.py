"""The music of Did You Hear That?: 100 BPM, the game's own beat, D minor turning to F major at the result.

The motif is the question itself, four notes rising: did (D) you (F) hear (E) that (A). It is heard
broken at the start, whole when the search settles, and in F major on the name.
The house's own sounds (audio/game/, rendered from the game's synth code) play at the times the visit's log gives.
"""
from synth import *

GAME = BUILD.parent / "audio/game"
@lru_cache(None)
def game(name):
    x = wavfile.read(GAME / f"{name}.wav")[1].astype(float)
    if x.ndim > 1: x = x.mean(axis=1)
    return x / np.abs(x).max()
# A creature at its level: −20 dB is the loudest in these scenes. The scale is halved so the quietest still reaches a laptop speaker.
creature = lambda c: game(c["wav"]) * .55 * 10 ** ((c["level"] + 20) / 40)
EXTRA = {
    "creature": ("a creature of the house makes its sound, at its level", 1.0, .15, creature),
    "chime":    ("the game's own chime after a catch", .55, .3, lambda c: game("catch-chime")),
    "snuff":    ("a missed creature bites Jack's candle", .9, .2, lambda c: game("jack-snuff")),
}

MOTIF = (74, 77, 76, 81)                                  # did you hear that?
def motif(b, notes_=MOTIF, voice=lambda m: bell(m, 2.2), g=.3, beats=(0, 1, 2, 3.5), bus="piano"):
    notes(bus, [(bar_s(b) + x * BEAT, m, g) for x, m in zip(beats, notes_)], voice)
bar_s = lambda b: b * BAR
beat_kick = lambda b, g=.7: drums(b, kicks=(0, 1, 2, 3), g=g)          # the yard's soft beat

# 0–4  cold open: only the yard's beat and a low drone, so the creatures are heard
for b in range(4): beat_kick(b, .55)
drone(0, 4 * BAR, (38, 45), .07)

# 4–8  the person: a thin piano, the question asked and not finished
for b, c in ((4, "Dm"), (5, "Bb"), (6, "Dm"), (7, "A")):
    padbar(b, c, .38, .8)
notes("piano", [(bar_s(4) + BEAT * k, m, .32) for k, m in ((0, 74), (1, 77), (2, 76))], lambda m: piano(m, 3, 1.2))
notes("piano", [(bar_s(6) + BEAT * k, m, .3) for k, m in ((0, 74), (1, 77), (2, 76))], lambda m: piano(m, 3, 1.2))
ticks(6, (0, .5, 1, 1.5, 2, 2.5, 3, 3.5), .05); ticks(7, (0, .5, 1, 1.5, 2), .05)
B["pad"].add(bar_s(8) - 2 * BEAT, swell(chord("Dm")[1], 1.5 * BEAT), .9)   # breath before the title

# 8–12  the house: the title lands, then the door
for b, c in ((8, "Dm"), (9, "Bb"), (10, "Gm"), (11, "A")):
    padbar(b, c, .6, .9); bassline(b, c, ((0, 0), (2.5, 0)), .4)
motif(8, (74, 77, 76), g=.34, beats=(0, 1, 2))
arp(10, "Gm", .22, .9); arp(11, "A", .24, .9)

# 12–16  the roll call: a marimba walking, one note for each creature
for b, c in ((12, "Dm"), (13, "Bb"), (14, "F"), (15, "C")):
    arp(b, c, .26, 1, voice=marimba); padbar(b, c, .45); bassline(b, c, ((0, 0), (2, 7)), .36)
    drums(b, kicks=(0, 2), hats=(1, 3), g=.6)

# 16–28  the counted room: the beat carries on, quieter under the creatures, building
for b in range(16, 28):
    c = ("Dm", "Bb", "Gm", "A")[b % 4]
    padbar(b, c, .34, .8)
    if b < 24:
        drums(b, kicks=(0, 1, 2, 3), hats=(.5, 1.5, 2.5, 3.5) if b >= 18 else (), claps=(1, 3) if b >= 20 else (), g=.7)
        bassline(b, c, ((0, 0), (1.5, 0), (2, 12), (3, 0)) if b >= 20 else ((0, 0), (2, 0)), .34)
    else:                                                      # silent turns: the music thins so the silence is felt
        drums(b, kicks=(0, 2), g=.45)
    if b in (19, 23): B["pad"].add(bar_s(b + 1) - BEAT, swell(chord("Dm")[1], BEAT), .6)

# 28–34  the search drawn: everything, and the motif whole
for b, c in ((28, "Dm"), (29, "Bb"), (30, "F"), (31, "C"), (32, "Dm"), (33, "A")):
    arp(b, c, .32, 1.1); arp(b, c, .14, 1.2, .25, 12, .7)
    padbar(b, c, .6, 1.05); bassline(b, c, ((0, 0), (.75, 0), (1.5, 12), (2, 0), (2.75, 0), (3.5, 12)), .4, .36)
    drums(b, kicks=(0, 1, 2, 3), hats=(.5, 1.5, 2.5, 3.5), claps=(1, 3), shakes=[k / 4 for k in range(16)], g=.85)
motif(30, g=.32); motif(32, g=.36)

# 34–42  the result: the question answered, in F major
for b, c in ((34, "F"), (35, "C"), (36, "Dm"), (37, "Bb"), (38, "F"), (39, "C"), (40, "Bb"), (41, "C")):
    padbar(b, c, .55, 1); bassline(b, c, ((0, 0), (2, 0)), .38)
    arp(b, c, .2, 1, voice=marimba)
    if b >= 38: drums(b, kicks=(0, 2), hats=(1, 3), g=.5)
motif(34, (77, 81, 79, 84), g=.36)

# 42–46  what it can and cannot tell: quiet, a piano alone
for b, c in ((42, "Bb"), (43, "F"), (44, "Gm"), (45, "C")):
    padbar(b, c, .42, .8)
notes("piano", [(bar_s(42) + BEAT * k, m, .26) for k, m in ((0, 70), (2, 69), (4, 67), (6, 65), (8, 67), (10, 72))], lambda m: piano(m, 3, 1))

# 46–52  built with Kiro: a pulse that counts
for b, c in ((46, "Dm"), (47, "Bb"), (48, "F"), (49, "C"), (50, "Dm"), (51, "C")):
    arp(b, c, .26, 1.05, .25); padbar(b, c, .5); bassline(b, c, ((0, 0), (1, 0), (2, 0), (3, 0)), .34, .3)
    drums(b, kicks=(0, 2), hats=(.5, 1.5, 2.5, 3.5), g=.6)
B["pad"].add(bar_s(52) - BEAT, swell(chord("F")[1], BEAT), .8)

# 52–56  the name: the motif in F major, and rest
padbar(52, "F", .65, attack=.06, bars=2, release=2); bassline(52, "F", ((0, 0),), .45, 3)
padbar(54, "Bb", .5, bars=1); padbar(55, "F", .55, release=2.5)
motif(53, (77, 81, 79, 84), voice=lambda m: bell(m, 3.2), g=.36)

play_cues(EXTRA)
finish(level=[(0, .5), (4 * BAR, .8), (8 * BAR, 1), (16 * BAR - .1, 1), (16 * BAR, .55), (28 * BAR - .1, .55),
              (28 * BAR, 1), (34 * BAR, .9), (42 * BAR, .75), (46 * BAR, .9), (52 * BAR, 1)])
