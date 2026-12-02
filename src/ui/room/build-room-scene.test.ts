import { describe, expect, it } from "vitest";
import { buildRoomScene, type SceneWords } from "./build-room-scene";

const words: SceneWords = {
  sceneLabel: "Yard",
  comboWord: "Combo",
  scoreWord: "Score",
  warmUpWord: "Warm-up",
  judgementWords: {
    perfect: "Perfect",
    great: "Great",
    good: "Good",
    miss: "Missed",
    wrong: "Wrong",
    trick: "Trick",
    steady: "Steady",
  },
  kickAtNothingWord: "Nothing",
};

interface FakeElement {
  readonly tag: string;
  className: string;
  textContent: string;
  hidden: boolean;
  width: number;
  height: number;
  isConnected: boolean;
  readonly dataset: Record<string, string | undefined>;
  readonly style: {
    width: string;
    height: string;
    setProperty: (name: string, value: string) => void;
  };
  readonly children: FakeElement[];
  append: (...nodes: unknown[]) => void;
  replaceChildren: (...nodes: unknown[]) => void;
  setAttribute: (name: string, value: string) => void;
  getAttribute: (name: string) => string | null;
  removeAttribute: (name: string) => void;
  addEventListener: (type: string, listener: () => void) => void;
  getBoundingClientRect: () => { width: number; height: number };
  getContext: (kind: string) => CanvasRenderingContext2D | null;
}

interface ContextStats {
  radialGradients: number;
  linearGradients: number;
  vignetteStops: string[];
  globalAlphas: number[];
}

function createFakeContext(
  stats?: ContextStats,
  onVignetteStop?: (stop: string) => void,
): CanvasRenderingContext2D {
  const state = { globalAlpha: 1 };
  const noop = () => {};
  return new Proxy(state, {
    get(target, prop) {
      if (prop === "globalAlpha") {
        return target.globalAlpha;
      }
      if (prop === "createRadialGradient") {
        return (...args: number[]) => {
          if (stats !== undefined) {
            stats.radialGradients += 1;
          }
          // Vignette uses r1 = Math.max(width, height) * 0.8 (large radius).
          const isVignette = (args[5] ?? 0) > 200;
          return {
            addColorStop: (_offset: number, colour: string) => {
              if (isVignette && colour !== "rgba(0, 0, 0, 0)") {
                stats?.vignetteStops.push(colour);
                onVignetteStop?.(colour);
              }
            },
          };
        };
      }
      if (prop === "createLinearGradient") {
        return () => {
          if (stats !== undefined) {
            stats.linearGradients += 1;
          }
          return { addColorStop: noop };
        };
      }
      if (prop === "getImageData") {
        return () => ({ data: new Uint8ClampedArray(4) });
      }
      return noop;
    },
    set(target, prop, value: unknown) {
      if (prop === "globalAlpha" && typeof value === "number") {
        target.globalAlpha = value;
        stats?.globalAlphas.push(value);
      }
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function createSceneHarness(options: { reducedMotion?: boolean } = {}) {
  let reducedMotion = options.reducedMotion ?? false;
  let nowMs = 0;
  let rectWidth = 800;
  let rectHeight = 600;
  let nextTimerId = 1;
  const frames: FrameRequestCallback[] = [];
  const timers = new Map<number, () => void>();
  const clearedTimers: number[] = [];
  const docListeners = new Map<string, (() => void)[]>();
  const mediaListeners: (() => void)[] = [];
  const mainStats: ContextStats = {
    radialGradients: 0,
    linearGradients: 0,
    vignetteStops: [],
    globalAlphas: [],
  };
  let mainCanvas: FakeElement | null = null;
  let mainContext: CanvasRenderingContext2D | null = null;

  const makeElement = (tag: string): FakeElement => {
    const attrs = new Map<string, string>();
    const children: FakeElement[] = [];
    let ctx: CanvasRenderingContext2D | null = null;
    const el: FakeElement = {
      tag,
      className: "",
      textContent: "",
      hidden: false,
      width: 0,
      height: 0,
      isConnected: true,
      dataset: {},
      style: {
        width: "",
        height: "",
        setProperty() {},
      },
      children,
      append(...nodes) {
        children.push(...(nodes as FakeElement[]));
      },
      replaceChildren(...nodes) {
        children.length = 0;
        children.push(...(nodes as FakeElement[]));
      },
      setAttribute(name, value) {
        attrs.set(name, value);
      },
      getAttribute(name) {
        return attrs.get(name) ?? null;
      },
      removeAttribute(name) {
        attrs.delete(name);
      },
      addEventListener() {},
      getBoundingClientRect() {
        return { width: rectWidth, height: rectHeight };
      },
      getContext(kind) {
        if (kind !== "2d") {
          return null;
        }
        if (ctx === null) {
          if (tag === "canvas" && mainCanvas === el) {
            ctx = createFakeContext(mainStats);
            mainContext = ctx;
          } else {
            ctx = createFakeContext();
          }
        }
        return ctx;
      },
    };
    if (tag === "canvas" && mainCanvas === null) {
      mainCanvas = el;
    }
    return el;
  };

  const fakeDoc = {
    hidden: false,
    visibilityState: "visible" as DocumentVisibilityState,
    defaultView: null as unknown as Window,
    createElement(tag: string) {
      return makeElement(tag) as unknown as HTMLElement;
    },
    addEventListener(type: string, listener: () => void) {
      const list = docListeners.get(type) ?? [];
      list.push(listener);
      docListeners.set(type, list);
    },
  };

  const fakeWindow = {
    document: fakeDoc as unknown as Document,
    devicePixelRatio: 1,
    navigator: { userAgent: "Mozilla/5.0 Test" },
    performance: {
      now: () => nowMs,
    },
    requestAnimationFrame(cb: FrameRequestCallback) {
      frames.push(cb);
      return frames.length;
    },
    setTimeout(cb: () => void) {
      const id = nextTimerId;
      nextTimerId += 1;
      timers.set(id, cb);
      return id;
    },
    clearTimeout(id: number) {
      clearedTimers.push(id);
      timers.delete(id);
    },
    addEventListener() {},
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
  };
  fakeDoc.defaultView = fakeWindow as unknown as Window;

  const scene = buildRoomScene(fakeDoc as unknown as Document, words);

  function flushFrame(atMs: number): void {
    nowMs = atMs;
    const batch = frames.splice(0, frames.length);
    for (const cb of batch) {
      cb(atMs);
    }
  }

  function setHidden(hidden: boolean): void {
    fakeDoc.hidden = hidden;
    fakeDoc.visibilityState = hidden ? "hidden" : "visible";
    for (const fn of docListeners.get("visibilitychange") ?? []) {
      fn();
    }
  }

  function setReducedMotion(next: boolean): void {
    reducedMotion = next;
    for (const fn of mediaListeners) {
      fn();
    }
  }

  function setSize(w: number, h: number): void {
    rectWidth = w;
    rectHeight = h;
  }

  return {
    scene,
    frames,
    timers,
    clearedTimers,
    mainStats,
    flushFrame,
    setHidden,
    setReducedMotion,
    setSize,
    get mainContext() {
      return mainContext;
    },
    asFakeElement(): FakeElement {
      return scene.element as unknown as FakeElement;
    },
  };
}

describe("buildRoomScene", () => {
  it("damps flame at the same rate at 60Hz and 120Hz and clamps large frame gaps", () => {
    const hz60 = createSceneHarness({ reducedMotion: true });
    const hz120 = createSceneHarness({ reducedMotion: true });

    for (const h of [hz60, hz120]) {
      h.flushFrame(0);
      h.scene.setStanding(
        { score: 0, combo: 0, flame: 0, label: "0", relitLine: null },
        false,
      );
    }

    // Advance both by 200ms: 12 frames at 60Hz vs 24 frames at 120Hz.
    for (let i = 1; i <= 12; i += 1) {
      hz60.flushFrame((i * 1000) / 60);
    }
    for (let i = 1; i <= 24; i += 1) {
      hz120.flushFrame((i * 1000) / 120);
    }

    const last60 = hz60.mainStats.vignetteStops.at(-1);
    const last120 = hz120.mainStats.vignetteStops.at(-1);
    expect(last60).toBeDefined();
    expect(last60).toBe(last120);

    // A huge timestamp jump (5s) must be clamped so flame does not jump straight to 0 in one frame.
    const jump = createSceneHarness({ reducedMotion: true });
    jump.flushFrame(0);
    jump.scene.setStanding(
      { score: 0, combo: 0, flame: 0, label: "0", relitLine: null },
      false,
    );
    jump.flushFrame(5000);
    // At dt clamped to 0.05s, flameShown ≈ exp(-0.25) ≈ 0.779, still well above 0.
    expect(jump.frames).toHaveLength(1);
  });

  it("pauses rAF while hidden or static under reduced motion and resumes on visibility or state change", () => {
    const h = createSceneHarness({ reducedMotion: false });
    expect(h.frames).toHaveLength(1);

    h.flushFrame(16);
    expect(h.frames).toHaveLength(1);

    // Hiding the document stops scheduling further frames.
    h.setHidden(true);
    h.flushFrame(32);
    expect(h.frames).toHaveLength(0);

    // Becoming visible resumes rAF.
    h.setHidden(false);
    expect(h.frames).toHaveLength(1);

    // Switching to reduced motion paints one static frame and stops ticking.
    h.setReducedMotion(true);
    h.flushFrame(48);
    expect(h.frames).toHaveLength(0);

    // Lowering flame wakes the loop until it settles, and clearing standing wakes it back up.
    h.scene.setStanding(
      { score: 100, combo: 1, flame: 0.2, label: "100", relitLine: null },
      false,
    );
    expect(h.frames).toHaveLength(1);
    for (let t = 64; t <= 4000 && h.frames.length > 0; t += 50) {
      h.flushFrame(t);
    }
    expect(h.frames).toHaveLength(0);

    h.scene.setStanding(null, false);
    expect(h.frames).toHaveLength(1);
  });

  it("stops ticking when the scene element is disconnected", () => {
    const h = createSceneHarness({ reducedMotion: false });
    h.flushFrame(16);
    expect(h.frames).toHaveLength(1);

    h.asFakeElement().isConnected = false;
    h.flushFrame(32);
    expect(h.frames).toHaveLength(0);
  });

  it("caches fog, vignette, and smoke gradients across frames and rebuilds vignette on resize", () => {
    const h = createSceneHarness({ reducedMotion: false });
    h.scene.setFrontDoor(true);
    h.flushFrame(16);
    const afterFirstFrame = h.mainStats.radialGradients;

    // On front door, subsequent frames at the same size reuse cached fog, pool, and vignette gradients.
    h.flushFrame(32);
    h.flushFrame(48);
    expect(h.mainStats.radialGradients).toBe(afterFirstFrame);

    // Smoke particles share a single cached unit radial gradient across frames.
    h.scene.passed("steady", null);
    h.flushFrame(64);
    const afterFirstSmoke = h.mainStats.radialGradients;
    expect(afterFirstSmoke).toBe(afterFirstFrame + 1);
    h.flushFrame(80);
    h.flushFrame(96);
    expect(h.mainStats.radialGradients).toBe(afterFirstSmoke);

    // Resizing rebuilds the vignette gradient once.
    h.setSize(1024, 768);
    h.flushFrame(112);
    expect(h.mainStats.radialGradients).toBe(afterFirstSmoke + 1);
  });

  it("cancels pending slipped() timers when clear() is called", () => {
    const h = createSceneHarness({ reducedMotion: true });
    h.flushFrame(0);

    h.scene.slipped("left", "cellar", "miss");
    expect(h.timers.size).toBe(1);

    h.scene.clear();
    expect(h.timers.size).toBe(0);
    expect(h.clearedTimers).toHaveLength(1);
  });
});
