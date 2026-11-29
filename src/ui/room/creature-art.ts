import type { GhostSoundId } from "../../config/sound-id";
import { paintCreature } from "./creature-paint";

/**
 * How a creature is drawn. `awake`: as it stands in the room. `asleep`: once it has gone home,
 * with its eyes shut. `outline`: the faint shape of one that went by.
 */
export type CreatureMood = "awake" | "asleep" | "outline";

/** Whether the page can paint at all: a page built for the tests has no canvas to paint on. */
export function canPaint(doc: Document): boolean {
  const view = doc.defaultView;
  return (
    view !== null &&
    typeof view.requestAnimationFrame === "function" &&
    !view.navigator.userAgent.includes("jsdom")
  );
}

/** Every portrait on the page, painted again on one shared frame clock. */
const portraits = new Set<HTMLCanvasElement>();
const seenConnected = new WeakSet<HTMLCanvasElement>();
const staticKey = new WeakMap<HTMLCanvasElement, string>();
const watchedWindows = new WeakSet<Window>();
const observers = new WeakMap<Window, ResizeObserver>();
let ticking = false;

function ensureTicking(view: Window | null | undefined): void {
  if (
    view === null ||
    view === undefined ||
    ticking ||
    portraits.size === 0 ||
    view.document.visibilityState === "hidden"
  ) {
    return;
  }
  ticking = true;
  view.requestAnimationFrame(tick);
}

function watchWindow(view: Window): void {
  if (watchedWindows.has(view)) {
    return;
  }
  watchedWindows.add(view);
  view.document.addEventListener("visibilitychange", () => {
    if (view.document.visibilityState !== "hidden") {
      ensureTicking(view);
    }
  });
  view.addEventListener("resize", () => {
    ensureTicking(view);
  });
  view
    .matchMedia?.("(prefers-reduced-motion: reduce)")
    .addEventListener?.("change", () => {
      ensureTicking(view);
    });
  const ResizeObserverCtor = (
    view as Window & { ResizeObserver?: typeof ResizeObserver }
  ).ResizeObserver;
  if (typeof ResizeObserverCtor === "function") {
    observers.set(
      view,
      new ResizeObserverCtor(() => {
        ensureTicking(view);
      }),
    );
  }
}

function paintPortrait(
  canvas: HTMLCanvasElement,
  nowMs: number,
  still: boolean,
): "hidden" | "static" | "animating" {
  const cssWidth = canvas.clientWidth;
  const cssHeight = canvas.clientHeight;
  if (cssWidth === 0 || cssHeight === 0) {
    return "hidden";
  }
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    return "static";
  }
  const ratio = Math.min(
    2,
    canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1,
  );
  const width = Math.max(1, Math.round(cssWidth * ratio));
  const height = Math.max(1, Math.round(cssHeight * ratio));
  const id = canvas.dataset.creature as GhostSoundId;
  const mood = (canvas.dataset.mood ?? "awake") as CreatureMood;
  const isStatic = still || mood === "asleep";
  const key = `${String(width)}x${String(height)}:${mood}:${still ? "1" : "0"}`;
  if (isStatic && staticKey.get(canvas) === key) {
    return "static";
  }
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const scale = Math.min(width, height) / 112;
  ctx.translate(width / 2, height / 2 + 50 * scale);
  ctx.scale(scale, scale);
  if (mood === "outline") {
    ctx.globalAlpha = 0.35;
  }
  // A creature asleep (or under reduced motion) keeps still; an awake one breathes and blinks.
  // Each keeps its own phase, so the row never moves in step.
  const phase =
    canvas.dataset.phase === undefined ? 0 : Number(canvas.dataset.phase);
  paintCreature(ctx, id, {
    t: isStatic ? phase : nowMs / 1000 + phase,
    mood: mood === "asleep" ? "asleep" : "awake",
    stride: 0,
    menace: 0,
  });
  if (isStatic) {
    staticKey.set(canvas, key);
    return "static";
  }
  staticKey.delete(canvas);
  return "animating";
}

function tick(nowMs: number): void {
  let firstView: Window | null = null;
  let keepTicking = false;
  for (const canvas of portraits) {
    const view = canvas.ownerDocument.defaultView;
    if (firstView === null && view !== null) {
      firstView = view;
    }
    if (canvas.isConnected) {
      seenConnected.add(canvas);
    } else if (seenConnected.has(canvas)) {
      portraits.delete(canvas);
      staticKey.delete(canvas);
      if (view !== null) {
        observers.get(view)?.unobserve(canvas);
      }
      continue;
    } else {
      keepTicking = true;
      continue;
    }
    if (canvas.ownerDocument.visibilityState === "hidden") {
      continue;
    }
    const still =
      view?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (paintPortrait(canvas, nowMs, still) === "animating") {
      keepTicking = true;
    }
  }
  if (
    !keepTicking ||
    portraits.size === 0 ||
    firstView === null ||
    firstView.document.visibilityState === "hidden"
  ) {
    ticking = false;
    return;
  }
  firstView.requestAnimationFrame(tick);
}

let phaseCount = 0;

/**
 * Draws a creature as one canvas that paints itself again every frame (the rhythm game,
 * 2026-11-18). The drawing says nothing the words beside it do not say, so it is hidden from
 * anything that reads the page aloud. Its glow comes from `room.css`, by `data-creature`.
 */
export function drawCreature(
  doc: Document,
  id: GhostSoundId,
  mood: CreatureMood = "awake",
): HTMLCanvasElement {
  const canvas = doc.createElement("canvas");
  canvas.className = "creature-art";
  canvas.dataset.creature = id;
  canvas.dataset.mood = mood;
  phaseCount += 1;
  canvas.dataset.phase = String((phaseCount * 0.37) % 3);
  canvas.setAttribute("aria-hidden", "true");
  if (canPaint(doc)) {
    portraits.add(canvas);
    const view = doc.defaultView;
    if (view !== null) {
      watchWindow(view);
      observers.get(view)?.observe(canvas);
      ensureTicking(view);
    }
  }
  return canvas;
}

/** Changes how a drawn creature looks. */
export function setCreatureMood(art: Element, mood: CreatureMood): void {
  if (art.getAttribute("data-mood") !== mood) {
    art.setAttribute("data-mood", mood);
    staticKey.delete(art as HTMLCanvasElement);
    ensureTicking(art.ownerDocument.defaultView);
  }
}

/** Stops painting portraits that have left the page for good. */
export function forgetLostPortraits(): void {
  for (const canvas of portraits) {
    if (!canvas.isConnected) {
      portraits.delete(canvas);
      staticKey.delete(canvas);
      const view = canvas.ownerDocument.defaultView;
      if (view !== null) {
        observers.get(view)?.unobserve(canvas);
      }
    }
  }
}
