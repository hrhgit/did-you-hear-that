/** How long a line stays under the room before it fades. */
const captionShownMs = 4200;

/** How long the two lines stay once a note stands under the first: there is more to read. */
const captionWithNoteShownMs = 6000;

/** How long the lines stay once the one they are about has begun to leave the room. */
const captionHurriedMs = 1300;

/** How a line under the room is set: about a catch, about a sound that got away, or plain. */
export type CaptionTone = "catch" | "miss";

/** How a line is said: its tone, and the full sentence a screen reader reads if the line is shorter. */
export interface CaptionSay {
  readonly tone?: CaptionTone | undefined;
  /** Read out in place of `line`. The line on screen is short; this one is not shown. */
  readonly spoken?: string | undefined;
}

/** The lines under the room: what the house says about a sound that has been answered. */
export interface Caption {
  /**
   * Shows a line, replacing the one before it, and lets it fade after a few seconds. A `tone`
   * marks what the house says about a catch or a sound that got away (the game layer, 2026-11-17).
   * A `spoken` sentence is what a screen reader hears, in full, while the line on screen stays short.
   */
  say(line: string, options?: CaptionSay): void;
  /**
   * Adds a second line under the first, for something that follows from the sound just answered,
   * and keeps both a little longer.
   */
  note(line: string): void;
  /**
   * Lets the lines fade soon: the one they are about is leaving, and they must not stand under
   * the next one. Does nothing when no line is shown.
   */
  hurry(): void;
  /** Removes the lines at once, for a change of screen. */
  clear(): void;
}

/**
 * Creates the caption on three elements: the line, which is for the eye and hidden from a screen
 * reader; the note under it; and the spoken line, which is out of sight and announces itself
 * politely, so that a screen reader hears the full sentence. Each text stays in its element while
 * it fades, so a screen reader is not cut off.
 */
export function createCaption(
  view: Window,
  element: HTMLElement,
  noteElement: HTMLElement,
  spokenElement: HTMLElement,
): Caption {
  let hide: number | null = null;
  const cancel = (): void => {
    if (hide !== null) {
      view.clearTimeout(hide);
      hide = null;
    }
  };
  const hideAfter = (shownMs: number): void => {
    cancel();
    hide = view.setTimeout(() => {
      delete element.dataset.shown;
      delete noteElement.dataset.shown;
      hide = null;
    }, shownMs);
  };
  return {
    say(line, options) {
      element.textContent = line;
      element.dataset.shown = "true";
      const tone = options?.tone;
      if (tone === undefined) {
        delete element.dataset.tone;
      } else {
        element.dataset.tone = tone;
      }
      spokenElement.textContent = options?.spoken ?? line;
      // The note of the sound before fades with its words in place. It is not cut off.
      delete noteElement.dataset.shown;
      hideAfter(captionShownMs);
    },
    note(line) {
      noteElement.textContent = line;
      noteElement.dataset.shown = "true";
      hideAfter(captionWithNoteShownMs);
    },
    hurry() {
      if (hide !== null) {
        hideAfter(captionHurriedMs);
      }
    },
    clear() {
      cancel();
      delete element.dataset.shown;
      delete noteElement.dataset.shown;
      element.textContent = "";
      noteElement.textContent = "";
      spokenElement.textContent = "";
    },
  };
}
