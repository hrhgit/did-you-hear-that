import type { GhostSoundId } from "../../config/sound-id";
import {
  drawCreature,
  forgetLostPortraits,
  setCreatureMood,
} from "./creature-art";

/** One creature as its card shows it. Plain data: every word comes from `src/copy`. */
export interface ShelfCreature {
  readonly id: GhostSoundId;
  /** Its own name: "Squeak". */
  readonly name: string;
  /**
   * `calling`: it is the one making its sound at the roll call. `about`: its search is under way.
   * `gone`: its search is over and it has gone home.
   */
  readonly state: "calling" | "about" | "gone";
  /**
   * Its badge at the corner of its portrait: its catches, or that it has gone home. Null where
   * nothing counts yet.
   */
  readonly statusLine: string | null;
  /**
   * The quietest catch on each side, between the loudest sound this creature makes (0) and the
   * quietest it can make (1), or null before the first catch on that side. The two sides of one
   * creature can be set against each other. Creatures cannot, so nothing joins one card to
   * another (wording.md).
   */
  readonly depth: Readonly<Record<"left" | "right", number | null>>;
  /** The card in words, for a visitor who cannot see it. */
  readonly label: string;
}

/** The row of creature cards along the foot of the room. */
export interface CreatureShelf {
  readonly element: HTMLElement;
  /**
   * Shows these creatures in order. `showRecords` offers the listening records: each card can be
   * chosen, and the chosen creature's quietest catch on each side is shown under the row. The
   * page offers them only while a room that counts is paused, never while a sound may come
   * (one-room design.md, D11). Nothing is chosen until the visitor chooses.
   */
  show(creatures: readonly ShelfCreature[], showRecords?: boolean): void;
  /** Lights a creature's card for a moment: one of its sounds was caught. */
  flash(id: GhostSoundId): void;
}

interface Card {
  readonly element: HTMLElement;
  readonly face: HTMLButtonElement;
  readonly art: HTMLCanvasElement;
  readonly flash: HTMLElement;
  readonly name: HTMLElement;
  readonly status: HTMLElement;
}

export function buildCreatureShelf(
  doc: Document,
  copy: {
    /** The name of the row, for a visitor who cannot see it. */
    readonly label: string;
    /** Under the row while the records are offered and no creature is chosen yet. */
    readonly choosePrompt: string;
    readonly quietestCatch: string;
    readonly noCatches: string;
    readonly louder: string;
    readonly quieter: string;
    readonly earMarks: Readonly<Record<"left" | "right", string>>;
  },
): CreatureShelf {
  const span = (
    className: string,
    children: readonly (Node | string)[] = [],
  ): HTMLElement => {
    const element = doc.createElement("span");
    element.className = className;
    element.append(...children);
    return element;
  };

  const element = doc.createElement("div");
  element.className = "creature-shelf";
  element.hidden = true;
  const list = doc.createElement("ul");
  list.className = "creature-list";
  list.setAttribute("aria-label", copy.label);
  list.setAttribute("role", "list");

  const sides = ["left", "right"] as const;
  const marks = {
    left: span("creature-scale-mark creature-scale-left", [copy.earMarks.left]),
    right: span("creature-scale-mark creature-scale-right", [
      copy.earMarks.right,
    ]),
  };
  const axis = span("creature-scale-axis", [
    span("creature-scale-end", [copy.louder]),
    span("creature-scale-track", [marks.left, marks.right]),
    span("creature-scale-end", [copy.quieter]),
  ]);
  const empty = span("creature-scale-empty", [copy.noCatches]);
  const scale = doc.createElement("div");
  scale.className = "creature-scale";
  // The same records are already available in the creature buttons' descriptions.
  scale.setAttribute("aria-hidden", "true");
  scale.hidden = true;
  scale.append(span("creature-scale-title", [copy.quietestCatch]), axis, empty);
  const prompt = doc.createElement("p");
  prompt.className = "creature-scale-prompt";
  prompt.textContent = copy.choosePrompt;
  prompt.hidden = true;
  element.append(list, scale, prompt);

  const cards = new Map<GhostSoundId, Card>();
  let displayedCreatures: readonly ShelfCreature[] = [];
  let selectedId: GhostSoundId | null = null;
  let recordsShown = false;
  let idsShown = "";

  const showSelection = (): void => {
    const selected = displayedCreatures.find(({ id }) => id === selectedId);
    for (const [id, { face }] of cards) {
      face.disabled = !recordsShown;
      if (recordsShown) {
        const pressed = String(id === selectedId);
        if (face.getAttribute("aria-pressed") !== pressed) {
          face.setAttribute("aria-pressed", pressed);
        }
      } else {
        face.removeAttribute("aria-pressed");
      }
    }
    scale.hidden = !recordsShown || selected === undefined;
    prompt.hidden = !recordsShown || selected !== undefined;
    element.dataset.records = recordsShown ? "shown" : "none";
    if (scale.hidden || selected === undefined) {
      return;
    }
    const hasCatch = sides.some((side) => selected.depth[side] !== null);
    axis.hidden = !hasCatch;
    empty.hidden = hasCatch;
    for (const side of sides) {
      const mark = marks[side];
      const depth = selected.depth[side];
      mark.hidden = depth === null;
      if (depth !== null) {
        mark.style.setProperty("--creature-depth", String(depth));
      }
    }
  };

  const build = (id: GhostSoundId): Card => {
    const art = drawCreature(doc, id);
    const flash = span("creature-card-flash");
    const name = span("creature-name");
    const status = span("creature-status");
    // A small headstone over the portrait once it has gone home. Its words are the badge's.
    const goneMark = span("creature-gone-mark");
    goneMark.setAttribute("aria-hidden", "true");
    const face = doc.createElement("button");
    face.type = "button";
    face.className = "creature-card-face";
    face.append(
      flash,
      span("creature-portrait", [art, goneMark]),
      name,
      status,
    );
    face.addEventListener("click", () => {
      selectedId = id;
      showSelection();
    });
    const item = doc.createElement("li");
    item.className = "creature-card";
    item.dataset.creature = id;
    item.append(face);
    return { element: item, face, art, flash, name, status };
  };

  const setText = (target: HTMLElement, text: string): void => {
    if (target.textContent !== text) {
      target.textContent = text;
    }
  };

  /** Starts a one-off mark again from its beginning, as a new catch does. */
  const restart = (target: HTMLElement, name: string): void => {
    delete target.dataset[name];
    // Reading the size makes the browser drop the old mark before the new one begins.
    void target.offsetWidth;
    target.dataset[name] = "true";
  };

  return {
    element,
    show(creatures, showRecords = false) {
      displayedCreatures = creatures;
      recordsShown = showRecords;
      element.hidden = creatures.length === 0;
      const ids = creatures.map(({ id }) => id).join(",");
      if (ids !== idsShown) {
        const hadCards = cards.size > 0;
        idsShown = ids;
        cards.clear();
        for (const { id } of creatures) {
          cards.set(id, build(id));
        }
        list.replaceChildren(
          ...[...cards.values()].map((card) => card.element),
        );
        if (hadCards && element.isConnected) {
          forgetLostPortraits();
        }
      }
      if (selectedId !== null && !cards.has(selectedId)) {
        selectedId = null;
      }
      for (const creature of creatures) {
        const card = cards.get(creature.id);
        if (card === undefined) {
          continue;
        }
        if (card.element.dataset.state !== creature.state) {
          card.element.dataset.state = creature.state;
        }
        setCreatureMood(
          card.art,
          creature.state === "gone" ? "asleep" : "awake",
        );
        setText(card.name, creature.name);
        const statusLine = creature.statusLine ?? "";
        const counted =
          card.status.textContent !== "" &&
          card.status.textContent !== statusLine &&
          creature.state === "about";
        setText(card.status, statusLine);
        if (counted) {
          // Its count went up: the badge jumps once.
          restart(card.status, "bump");
        }
        if (card.face.getAttribute("aria-description") !== creature.label) {
          card.face.setAttribute("aria-description", creature.label);
        }
      }
      showSelection();
    },
    flash(id) {
      const card = cards.get(id);
      if (card !== undefined) {
        // A new mark starts its fade from the beginning, and the creature jumps in its portrait.
        card.flash.replaceChildren(span("creature-card-glint"));
        restart(card.element, "caught");
      }
    },
  };
}
