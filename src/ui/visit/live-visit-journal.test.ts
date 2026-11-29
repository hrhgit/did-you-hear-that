import { describe, expect, it } from "vitest";
import { createLiveVisitJournal } from "./live-visit-journal";
import type { JournalEntry } from "../../session/visit-journal-entry";

interface FetchRecord {
  url: string;
  keepalive: boolean;
  entry: JournalEntry;
  resolve: (status: number) => void;
  reject: (err: unknown) => void;
}

class FakeStorage {
  getItem(key: string): string | null {
    return (this as unknown as Record<string, string | undefined>)[key] ?? null;
  }
  setItem(key: string, value: string): void {
    (this as unknown as Record<string, string>)[key] = value;
  }
  removeItem(key: string): void {
    delete (this as unknown as Record<string, string>)[key];
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function createFakeJournalWindow() {
  const storage = new FakeStorage();
  const listeners = new Map<string, (() => void)[]>();
  const timers: { id: number; cb: () => void; delay: number }[] = [];
  const fetches: FetchRecord[] = [];
  let nextTimerId = 1;
  let clockMs = 1000;

  const fakeWindow = {
    localStorage: storage as unknown as Storage,
    crypto: {
      getRandomValues(arr: Uint32Array) {
        arr.fill(0x12345678);
        return arr;
      },
    },
    performance: {
      now: () => (clockMs += 10),
    },
    setTimeout(cb: () => void, delay: number) {
      const id = nextTimerId++;
      timers.push({ id, cb, delay });
      return id;
    },
    addEventListener(type: string, listener: () => void) {
      const list = listeners.get(type) ?? [];
      list.push(listener);
      listeners.set(type, list);
    },
    fetch(url: string, init: RequestInit) {
      const entry = JSON.parse(String(init.body)) as JournalEntry;
      return new Promise<Response>((res, rej) => {
        fetches.push({
          url,
          keepalive: Boolean(init.keepalive),
          entry,
          resolve: (status: number) => res({ status } as Response),
          reject: rej,
        });
      });
    },
  };

  function emit(type: string): void {
    for (const fn of listeners.get(type) ?? []) {
      fn();
    }
  }

  function storedKinds(): string[] {
    return Object.keys(storage).map(
      (key) => (JSON.parse(storage.getItem(key)!) as JournalEntry).kind,
    );
  }

  return {
    view: fakeWindow as unknown as Window & typeof globalThis,
    timers,
    fetches,
    emit,
    storedKinds,
  };
}

describe("live-visit-journal pagehide delivery", () => {
  it("sends pageHiddenOrLeft with keepalive immediately even while another request is in flight", async () => {
    const h = createFakeJournalWindow();
    const journal = createLiveVisitJournal(h.view);

    journal.begin(42);
    expect(h.fetches).toHaveLength(1);
    expect(h.fetches[0]!.entry.kind).toBe("started");

    // Earlier request is still in flight when pagehide fires.
    h.emit("pagehide");
    expect(h.fetches).toHaveLength(2);
    expect(h.fetches[1]!.entry.kind).toBe("pageHiddenOrLeft");
    expect(h.fetches[1]!.keepalive).toBe(true);

    h.fetches[1]!.resolve(204);
    await flushMicrotasks();
    expect(h.storedKinds()).toEqual(["started"]);

    h.fetches[0]!.resolve(204);
    await flushMicrotasks();
    expect(h.storedKinds()).toEqual([]);
  });

  it("sends pageHiddenOrLeft with keepalive immediately even while a retry timer is scheduled", async () => {
    const h = createFakeJournalWindow();
    const journal = createLiveVisitJournal(h.view);

    journal.begin(42);
    h.fetches[0]!.reject(new Error("offline"));
    await flushMicrotasks();
    expect(h.timers).toHaveLength(1);
    expect(h.storedKinds()).toEqual(["started"]);

    // Retry timer is still pending when pagehide fires.
    h.emit("pagehide");
    expect(h.fetches).toHaveLength(2);
    expect(h.fetches[1]!.entry.kind).toBe("pageHiddenOrLeft");
    expect(h.fetches[1]!.keepalive).toBe(true);

    h.fetches[1]!.resolve(204);
    await flushMicrotasks();
    expect(h.storedKinds()).toEqual(["started"]);
  });

  it("keeps pageHiddenOrLeft in localStorage and schedules retry if keepalive request fails", async () => {
    const h = createFakeJournalWindow();
    const journal = createLiveVisitJournal(h.view);

    journal.begin(42);
    h.fetches[0]!.resolve(204);
    await flushMicrotasks();
    expect(h.storedKinds()).toEqual([]);

    h.emit("pagehide");
    expect(h.fetches).toHaveLength(2);
    expect(h.fetches[1]!.entry.kind).toBe("pageHiddenOrLeft");

    h.fetches[1]!.reject(new Error("aborted"));
    await flushMicrotasks();
    expect(h.storedKinds()).toEqual(["pageHiddenOrLeft"]);
    expect(h.timers).toHaveLength(1);

    const timer = h.timers.shift()!;
    timer.cb();
    expect(h.fetches).toHaveLength(3);
    h.fetches[2]!.resolve(204);
    await flushMicrotasks();
    expect(h.storedKinds()).toEqual([]);
  });
});
