import {
  isJournalEntry,
  type JournalEntry,
} from "../../session/visit-journal-entry";
import type { FlowPresentedTrial } from "../../session/create-swapped-repeat";
import type { VisitEvent, VisitSnapshot } from "../../session/visit-flow-types";
import { visitFlowConfig } from "../../config/visit-flow-config";

const pendingPrefix = "did-you-hear-that:pending-event:";
/** The development server acknowledges each event after writing it. Until
 * then it stays in this origin's outbox, including across reloads and tabs. */
export function createLiveVisitJournal(view: Window & typeof globalThis) {
  const pending = new Map<string, JournalEntry>();
  const inFlight = new Set<string>();
  let sending = false;
  let retry: number | undefined;
  let retryMs = 1000;
  let visit: string | undefined;
  let sequence = 0;
  let startedAt = 0;
  let previousStage = "";
  let storage: Storage | undefined;
  try {
    storage = view.localStorage;
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(pendingPrefix)) continue;
      const raw = storage.getItem(key);
      if (!raw) continue;
      try {
        const entry: unknown = JSON.parse(raw);
        if (
          isJournalEntry(entry) &&
          key === pendingPrefix + entry.visit + "/" + entry.sequence
        )
          pending.set(key, entry);
      } catch {
        /* A damaged entry must not block the rest of the queue. */
      }
    }
  } catch {
    // The live request still works when browser storage is unavailable.
  }
  function scheduleRetry() {
    if (retry !== undefined) return;
    retry = view.setTimeout(() => {
      retry = undefined;
      void flush();
    }, retryMs);
    retryMs = Math.min(retryMs * 2, 30000);
  }
  async function postEntry(
    key: string,
    entry: JournalEntry,
    keepalive: boolean,
  ) {
    inFlight.add(key);
    try {
      const response = await view.fetch("/__dev-visit-log?kind=event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry),
        keepalive,
      });
      if (response.status !== 204) throw new Error(String(response.status));
      pending.delete(key);
      retryMs = 1000;
      try {
        storage?.removeItem(key);
      } catch {
        /* Already acknowledged. */
      }
    } finally {
      inFlight.delete(key);
    }
  }
  async function flush() {
    if (sending || retry !== undefined || !pending.size) return;
    sending = true;
    try {
      for (const [key, entry] of pending) {
        if (inFlight.has(key)) continue;
        await postEntry(key, entry, entry.kind === "pageHiddenOrLeft");
      }
    } catch {
      scheduleRetry();
    } finally {
      sending = false;
    }
  }
  function note(kind: string, detail: unknown = null) {
    if (!visit) return;
    const entry: JournalEntry = {
      visit,
      sequence: ++sequence,
      kind,
      at: new Date().toISOString(),
      elapsedMs: Math.round(view.performance.now() - startedAt),
      detail,
    };
    const key = pendingPrefix + visit + "/" + sequence;
    pending.set(key, entry);
    try {
      storage?.setItem(key, JSON.stringify(entry));
    } catch {
      /* Keep sending from memory. */
    }
    if (kind === "pageHiddenOrLeft") {
      void postEntry(key, entry, true).catch(() => {
        scheduleRetry();
      });
      return;
    }
    void flush();
  }
  view.addEventListener("online", () => void flush());
  view.addEventListener("pagehide", () => note("pageHiddenOrLeft"));
  view.addEventListener("error", (e) => {
    if (e.message)
      note("error", { message: e.message, file: e.filename, line: e.lineno });
  });
  view.addEventListener("unhandledrejection", (e) => {
    note("unhandledRejection", String(e.reason));
  });
  void flush();
  return {
    begin(seed: number) {
      const random = view.crypto.getRandomValues(new Uint32Array(4));
      const suffix = Array.from(random, (n) =>
        n.toString(16).padStart(8, "0"),
      ).join("");
      visit = new Date().toISOString().replace(/[:.]/g, "-") + "-" + suffix;
      sequence = 0;
      previousStage = "";
      startedAt = view.performance.now();
      note("started", {
        pageSeed: seed,
        roomTimeLimitMs: visitFlowConfig.roomTimeLimitMs,
      });
    },
    note,
    presented: (trial: FlowPresentedTrial) => note("presented", trial),
    event(event: VisitEvent) {
      if (event.kind !== "turnCued") note(event.kind, event);
    },
    state(snapshot: VisitSnapshot) {
      const phase =
        snapshot.stage === "room" ? snapshot.practice?.phase : undefined;
      const reason = snapshot.pause?.reason;
      const state = {
        stage: snapshot.stage,
        phase,
        pause: reason,
        activationRefused: snapshot.activationRefused,
        ...(snapshot.stage === "headphoneCheck" && {
          awaitingAnswer: snapshot.awaitingAnswer,
          judgement: snapshot.judgement,
          playRefusal: snapshot.playRefusal,
        }),
        ...(snapshot.stage === "exit" || snapshot.stage === "unsupported"
          ? { reason: snapshot.reason }
          : {}),
        ...(snapshot.stage === "result" && {
          visitSeed: snapshot.visitLog.visitSeed,
        }),
        ...(snapshot.stage === "swappedRepeat" && {
          repeatPhase: snapshot.repeat.phase,
        }),
      };
      const signature = JSON.stringify(state);
      if (signature === previousStage) return;
      previousStage = signature;
      note("state", state);
      if (
        snapshot.stage === "entry" ||
        snapshot.stage === "exit" ||
        snapshot.stage === "unsupported"
      )
        visit = undefined;
    },
  };
}
