import type { Timer, TimerHandle } from "../../config/timer";

/** Show the runner's remaining time without advancing the game clock. */
export function createRoomCountdown(
  timer: Timer,
  element: Pick<HTMLElement, "textContent">,
): (remainingMs: number, running: boolean) => void {
  let tick: TimerHandle | undefined;

  return (remainingMs, running) => {
    if (tick !== undefined) {
      timer.clearTimeout(tick);
    }
    const endsAtMs = timer.now() + remainingMs;
    const render = (): void => {
      const leftMs = running
        ? Math.max(0, endsAtMs - timer.now())
        : remainingMs;
      const seconds = Math.ceil(leftMs / 1000);
      const minutes = Math.floor(seconds / 60);
      element.textContent = `${String(minutes)}:${String(seconds % 60).padStart(2, "0")}`;

      tick =
        running && seconds > 0
          ? timer.setTimeout(render, Math.ceil(leftMs - (seconds - 1) * 1000))
          : undefined;
    };
    render();
  };
}
