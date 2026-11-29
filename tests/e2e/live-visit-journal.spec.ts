import { expect, test } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "vite";
import { devVisitLog } from "../../vite.config";
import { isJournalEntry } from "../../src/session/visit-journal-entry";
import { answerRollCall, enterRoom, rollCallTurns } from "./visit-steps";
import { visitRooms } from "../../src/session/visit-rooms";

test.use({ launchOptions: { args: ["--mute-audio"] } });

test("an unfinished visit survives closing the page, including answers made while the log server was unavailable", async ({
  page,
  context,
}, info) => {
  test.setTimeout(120_000);
  const root = info.outputPath("visits");
  // Use the real game and middleware, with the test's own directory and browser storage.
  const server = await createServer({
    configFile: false,
    plugins: [devVisitLog(root)],
    server: { host: "127.0.0.1", port: 0, hmr: false },
    logLevel: "error",
  });
  try {
    await server.listen();
    const url = server.resolvedUrls!.local[0]!;
    await page.goto(url);
    await enterRoom(page);
    const live = join(root, "live");
    const visits = await readdir(live);
    expect(visits).toHaveLength(1);
    const directory = join(live, visits[0]!);
    const entries = async () => {
      const files = (await readdir(directory))
        .filter((f) => f.endsWith(".json"))
        .sort();
      return (
        await Promise.all(
          files.map(
            async (f) =>
              JSON.parse(await readFile(join(directory, f), "utf8")) as unknown,
          ),
        )
      ).filter(isJournalEntry);
    };
    await expect
      .poll(async () => (await entries()).some((e) => e.kind === "presented"))
      .toBe(true);
    await answerRollCall(
      page,
      rollCallTurns(visitRooms("full").map((r) => r.roomId)),
      false,
    );
    await expect
      .poll(
        async () => (await entries()).some((e) => e.kind === "trialScored"),
        { timeout: 15000 },
      )
      .toBe(true);
    expect(
      (await entries()).some(
        (e) =>
          e.kind === "roomClock" &&
          (e.detail as { phase: string }).phase === "running",
      ),
    ).toBe(true);
    let offline = true;
    await context.route("**/__dev-visit-log?kind=event", (route) =>
      offline ? route.abort() : route.continue(),
    );
    await page.keyboard.press("ArrowLeft");
    const queued = () =>
      page.evaluate(() =>
        Object.keys(localStorage)
          .filter((k) => k.startsWith("did-you-hear-that:pending-event:"))
          .map((k) => JSON.parse(localStorage.getItem(k)!)),
      );
    await expect
      .poll(async () => (await queued()).some((e) => e.kind === "answer"))
      .toBe(true);
    const offlineAnswer = (await queued())
      .filter(isJournalEntry)
      .find((e) => e.kind === "answer");
    expect(offlineAnswer).toBeDefined();
    await page.close();
    offline = false;
    const reopened = await context.newPage();
    await reopened.goto(url);
    await expect.poll(entries).toContainEqual(offlineAnswer);
    await expect
      .poll(async () =>
        reopened.evaluate(() =>
          Object.keys(localStorage).some((k) =>
            k.startsWith("did-you-hear-that:pending-event:"),
          ),
        ),
      )
      .toBe(false);
    const events = await entries();
    expect(events).toContainEqual(offlineAnswer);
    expect(events[0].kind).toBe("started");
    expect(events.map((e) => e.sequence)).toEqual(events.map((_, i) => i + 1));
    expect(
      events.some(
        (e) =>
          e.kind === "state" &&
          (e.detail as { stage: string }).stage === "result",
      ),
    ).toBe(false);
    // Repeating a request after a lost acknowledgement keeps the original event.
    const replay = await context.request.post(
      url + "__dev-visit-log?kind=event",
      { data: events[0] },
    );
    expect(replay.status()).toBe(204);
    expect(await entries()).toEqual(events);
    expect(
      (
        await context.request.post(url + "__dev-visit-log?kind=event", {
          data: { ...events[0], visit: "../invalid" },
        })
      ).status(),
    ).toBe(400);
  } finally {
    await server.close();
  }
});
