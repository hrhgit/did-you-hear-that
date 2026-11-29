import { expect, it } from "vitest";
import { createManualTimer } from "../../config/manual-timer";
import { createRoomCountdown } from "./room-countdown";

it("shows the remaining active time across a pause and resume", () => {
  const timer = createManualTimer();
  const display = { textContent: "" };
  const update = createRoomCountdown(timer, display);

  update(300_000, true);
  expect(display.textContent).toBe("5:00");
  timer.advanceBy(1_750);
  expect(display.textContent).toBe("4:59");

  update(298_250, false);
  timer.advanceBy(600_000);
  expect(display.textContent).toBe("4:59");
  expect(timer.pendingCount()).toBe(0);

  update(298_250, true);
  timer.advanceBy(249);
  expect(display.textContent).toBe("4:59");
  timer.advanceBy(1);
  expect(display.textContent).toBe("4:58");
  timer.advanceBy(298_000);
  expect(display.textContent).toBe("0:00");
  expect(timer.pendingCount()).toBe(0);
});
