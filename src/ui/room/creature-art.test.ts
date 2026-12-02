import { afterEach, describe, expect, it } from "vitest";
import {
  drawCreature,
  forgetLostPortraits,
  setCreatureMood,
} from "./creature-art";

interface FakeCanvas {
  className: string;
  dataset: Record<string, string | undefined>;
  clientWidth: number;
  clientHeight: number;
  width: number;
  height: number;
  isConnected: boolean;
  ownerDocument: Document;
  paintCount: number;
  setAttribute: (name: string, value: string) => void;
  getAttribute: (name: string) => string | null;
  getContext: (kind: string) => CanvasRenderingContext2D | null;
}

function createFakeContext(onPaint: () => void): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  const noop = () => {};
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === "clearRect") {
          return () => {
            onPaint();
          };
        }
        if (
          prop === "createRadialGradient" ||
          prop === "createLinearGradient"
        ) {
          return () => gradient;
        }
        return noop;
      },
      set() {
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

function createHarness(initialReducedMotion: boolean) {
  let reducedMotion = initialReducedMotion;
  const frames: FrameRequestCallback[] = [];
  const docListeners = new Map<string, (() => void)[]>();
  const winListeners = new Map<string, (() => void)[]>();
  const mediaListeners: (() => void)[] = [];
  const observed = new Set<HTMLCanvasElement>();
  const unobserved: HTMLCanvasElement[] = [];
  const created: FakeCanvas[] = [];

  class FakeResizeObserver {
    observe(target: Element) {
      observed.add(target as HTMLCanvasElement);
    }
    unobserve(target: Element) {
      observed.delete(target as HTMLCanvasElement);
      unobserved.push(target as HTMLCanvasElement);
    }
    disconnect() {
      observed.clear();
    }
  }

  const fakeDoc = {
    visibilityState: "visible" as DocumentVisibilityState,
    defaultView: null as unknown as Window,
    addEventListener(type: string, listener: () => void) {
      const list = docListeners.get(type) ?? [];
      list.push(listener);
      docListeners.set(type, list);
    },
    createElement(tag: string) {
      if (tag !== "canvas") {
        throw new Error(`Unexpected element: ${tag}`);
      }
      const attrs = new Map<string, string>();
      const dataset = new Proxy<Record<string, string | undefined>>(
        {},
        {
          get(target, prop) {
            if (typeof prop === "string") {
              return target[prop];
            }
            return undefined;
          },
          set(target, prop, value: string | undefined) {
            if (typeof prop === "string") {
              target[prop] = value;
              if (value === undefined) {
                attrs.delete(`data-${prop}`);
              } else {
                attrs.set(`data-${prop}`, value);
              }
            }
            return true;
          },
        },
      );
      const canvas: FakeCanvas = {
        className: "",
        dataset,
        clientWidth: 64,
        clientHeight: 64,
        width: 0,
        height: 0,
        isConnected: false,
        ownerDocument: fakeDoc as unknown as Document,
        paintCount: 0,
        setAttribute(name, value) {
          attrs.set(name, value);
          if (name.startsWith("data-")) {
            dataset[name.slice(5)] = value;
          }
        },
        getAttribute(name) {
          return attrs.get(name) ?? null;
        },
        getContext(kind) {
          if (kind !== "2d") return null;
          return createFakeContext(() => {
            canvas.paintCount += 1;
          });
        },
      };
      created.push(canvas);
      return canvas as unknown as HTMLCanvasElement;
    },
  };

  const fakeWindow = {
    document: fakeDoc as unknown as Document,
    devicePixelRatio: 1,
    navigator: { userAgent: "Mozilla/5.0 Test" },
    requestAnimationFrame(cb: FrameRequestCallback) {
      frames.push(cb);
      return frames.length;
    },
    addEventListener(type: string, listener: () => void) {
      const list = winListeners.get(type) ?? [];
      list.push(listener);
      winListeners.set(type, list);
    },
    matchMedia() {
      return {
        get matches() {
          return reducedMotion;
        },
        addEventListener(_type: string, listener: () => void) {
          mediaListeners.push(listener);
        },
      };
    },
    ResizeObserver: FakeResizeObserver,
  };
  fakeDoc.defaultView = fakeWindow as unknown as Window;

  function flushFrame(nowMs: number): void {
    const batch = frames.splice(0, frames.length);
    for (const cb of batch) {
      cb(nowMs);
    }
  }

  function triggerResize(): void {
    for (const fn of winListeners.get("resize") ?? []) {
      fn();
    }
  }

  function setReducedMotion(next: boolean): void {
    reducedMotion = next;
    for (const fn of mediaListeners) {
      fn();
    }
  }

  function cleanup(): void {
    for (const canvas of created) {
      canvas.isConnected = false;
    }
    forgetLostPortraits();
    flushFrame(0);
  }

  return {
    doc: fakeDoc as unknown as Document,
    frames,
    observed,
    unobserved,
    flushFrame,
    triggerResize,
    setReducedMotion,
    cleanup,
    asFake(canvas: HTMLCanvasElement): FakeCanvas {
      return canvas as unknown as FakeCanvas;
    },
  };
}

describe("creature-art portrait lifecycle", () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
  });

  it("drops a portrait disconnected before the first frame and stops ticking", () => {
    const h = createHarness(true);
    cleanups.push(h.cleanup);

    const canvas = drawCreature(h.doc, "cellar", "awake");
    expect(h.frames).toHaveLength(1);
    expect(h.observed.has(canvas)).toBe(true);

    // Frame 1 gives a newly created canvas one frame to attach to the DOM.
    h.flushFrame(16);
    expect(h.frames).toHaveLength(1);
    expect(h.asFake(canvas).paintCount).toBe(0);

    // Frame 2 sees it is still detached, drops it, unobserves it, and idles.
    h.flushFrame(32);
    expect(h.frames).toHaveLength(0);
    expect(h.unobserved).toContain(canvas);
    expect(h.observed.has(canvas)).toBe(false);
  });

  it("drops a previously connected portrait after disconnect and stays idle", () => {
    const h = createHarness(true);
    cleanups.push(h.cleanup);

    const canvas = drawCreature(h.doc, "corridor", "awake");
    h.asFake(canvas).isConnected = true;

    h.flushFrame(16);
    expect(h.asFake(canvas).paintCount).toBe(1);
    // Static under prefers-reduced-motion: no extra frame queued.
    expect(h.frames).toHaveLength(0);

    h.asFake(canvas).isConnected = false;
    h.triggerResize();
    expect(h.frames).toHaveLength(1);

    h.flushFrame(32);
    expect(h.frames).toHaveLength(0);
    expect(h.unobserved).toContain(canvas);
  });

  it("keeps and paints a portrait connected between frame 1 and frame 2", () => {
    const h = createHarness(true);
    cleanups.push(h.cleanup);

    const canvas = drawCreature(h.doc, "nursery", "awake");
    h.flushFrame(16);
    expect(h.frames).toHaveLength(1);

    h.asFake(canvas).isConnected = true;
    h.flushFrame(32);
    expect(h.asFake(canvas).paintCount).toBe(1);
    expect(h.unobserved).not.toContain(canvas);
    expect(h.frames).toHaveLength(0);
  });

  it("stops redrawing asleep portraits and repaints when mood changes", () => {
    const h = createHarness(false);
    cleanups.push(h.cleanup);

    const awake = drawCreature(h.doc, "cellar", "awake");
    const asleep = drawCreature(h.doc, "corridor", "asleep");
    h.asFake(awake).isConnected = true;
    h.asFake(asleep).isConnected = true;

    h.flushFrame(16);
    expect(h.asFake(awake).paintCount).toBe(1);
    expect(h.asFake(asleep).paintCount).toBe(1);
    expect(h.frames).toHaveLength(1);

    // Next frame repaints only the awake portrait; asleep stays cached.
    h.flushFrame(32);
    expect(h.asFake(awake).paintCount).toBe(2);
    expect(h.asFake(asleep).paintCount).toBe(1);
    expect(h.frames).toHaveLength(1);

    // Putting the awake portrait to sleep paints its asleep frame once, then stops ticking.
    setCreatureMood(awake, "asleep");
    h.flushFrame(48);
    expect(h.asFake(awake).paintCount).toBe(3);
    expect(h.asFake(asleep).paintCount).toBe(1);
    expect(h.frames).toHaveLength(0);

    // Waking a portrait back up schedules a frame and resumes animation.
    setCreatureMood(asleep, "awake");
    expect(h.frames).toHaveLength(1);
    h.flushFrame(64);
    expect(h.asFake(awake).paintCount).toBe(3);
    expect(h.asFake(asleep).paintCount).toBe(2);
    expect(h.frames).toHaveLength(1);
  });

  it("pauses and resumes animation when prefers-reduced-motion changes", () => {
    const h = createHarness(false);
    cleanups.push(h.cleanup);

    const canvas = drawCreature(h.doc, "stairs", "awake");
    h.asFake(canvas).isConnected = true;

    h.flushFrame(16);
    expect(h.asFake(canvas).paintCount).toBe(1);
    expect(h.frames).toHaveLength(1);

    // Enabling reduced motion draws one static frame and stops scheduling frames.
    h.setReducedMotion(true);
    h.flushFrame(32);
    expect(h.asFake(canvas).paintCount).toBe(2);
    expect(h.frames).toHaveLength(0);

    // Disabling reduced motion wakes the clock and resumes animating.
    h.setReducedMotion(false);
    expect(h.frames).toHaveLength(1);
    h.flushFrame(48);
    expect(h.asFake(canvas).paintCount).toBe(3);
    expect(h.frames).toHaveLength(1);
  });
});
