import { expect, type Page } from "@playwright/test";
import type { GhostSoundId } from "../../src/config/sound-id";
import {
  creatureIntroLine,
  oneRoomCopy,
  rollCallCaughtLine,
  rollCallCopy,
} from "../../src/copy/creature-copy";
import { frontDoorCopy } from "../../src/copy/front-door-copy";
import { headphoneCheckCopy } from "../../src/copy/headphone-check-copy";
import { roomCopy } from "../../src/copy/room-copy";
import { rulesCopy } from "../../src/copy/rules-copy";
import { visitCopy } from "../../src/copy/visit-copy";

// The steps from the front door into the one room, shared by the tests that walk a visit on the
// public page.

export const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name });
export const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
// The name of a way in is its words and its note, so it is found by its words alone.
export const quickVisit = (page: Page) =>
  page.getByRole("button", { name: frontDoorCopy.choices.full.button });

export async function enterHouse(page: Page): Promise<void> {
  await quickVisit(page).click();
  await expect(heading(page, visitCopy.headphoneCheckHeading)).toBeVisible();
}

/**
 * Plays the check hiss. The house refuses a play while a sound before it is still ending, and
 * asks for another press, so this presses until the answers can be given.
 */
export async function playCheck(page: Page): Promise<void> {
  await expect(async () => {
    await button(page, headphoneCheckCopy.playButton).click();
    await expect(button(page, headphoneCheckCopy.answers.left)).toBeEnabled({
      timeout: 400,
    });
  }).toPass({ timeout: 15_000 });
}

export async function checkHeadphones(page: Page): Promise<void> {
  await playCheck(page);
  await button(page, headphoneCheckCopy.answers.left).click();
  await expect(
    page.getByText(headphoneCheckCopy.judgementLines.correct),
  ).toBeVisible();
  await button(page, visitCopy.goOnButton).click();
  await expect(heading(page, rulesCopy.heading)).toBeVisible();
}

/** The picture of the one room, by the name it has for a visitor who cannot see it. */
export const roomPicture = (page: Page) =>
  page.getByRole("img", { name: oneRoomCopy.sceneLabel });

/** The heading over the roll call. It is plain text, so that the room has no heading of its own. */
export const rollCallHeading = (page: Page) =>
  page.locator(".visit-practice-heading");

/** The creatures' cards along the foot of the room, in visit order. */
export const creatureCards = (page: Page) =>
  page
    .getByRole("list", { name: oneRoomCopy.shelfLabel })
    .getByRole("listitem");

/**
 * Walks from the front door into the one room. It opens with the roll call, where each creature
 * makes its sound and nothing counts yet.
 */
export async function enterRoom(page: Page): Promise<void> {
  await enterHouse(page);
  await checkHeadphones(page);
  await button(page, rulesCopy.enterButton).click();
  await expect(roomPicture(page)).toBeVisible();
  await expect(rollCallHeading(page)).toHaveText(rollCallCopy.heading);
  await expect(button(page, roomCopy.pauseButton)).toBeVisible();
}

/** A side of the room: the answer a visitor gives. */
export type Side = "left" | "right";

/**
 * Gives one answer: the side's arrow key, or, by touch, a finger on that half of the screen at
 * the height of the doorways.
 */
export async function answerSide(
  page: Page,
  side: Side,
  byTouch: boolean,
): Promise<void> {
  if (!byTouch) {
    await page.keyboard.press(side === "left" ? "ArrowLeft" : "ArrowRight");
    return;
  }
  const size = page.viewportSize();
  if (size === null) {
    throw new Error("The page has no viewport.");
  }
  await page.touchscreen.tap(
    size.width * (side === "left" ? 0.25 : 0.75),
    size.height * 0.6,
  );
}

/** One turn of the roll call: whose practice sound it is, and the side it plays on. */
export interface RollCallTurn {
  readonly roomId: GhostSoundId;
  readonly side: Side;
}

/**
 * Every turn of the roll call of these creatures, in its order: for multi-room runs, each creature
 * in visit order alternating left and right; for a single room, left and then right.
 */
export function rollCallTurns(
  roomIds: readonly GhostSoundId[],
): RollCallTurn[] {
  if (roomIds.length <= 1) {
    return roomIds.flatMap((roomId) => [
      { roomId, side: "left" as const },
      { roomId, side: "right" as const },
    ]);
  }
  return roomIds.map((roomId, index) => ({
    roomId,
    side: index % 2 === 0 ? ("left" as const) : ("right" as const),
  }));
}

/**
 * Answers these turns of the roll call, each on the side it plays on. The page says who is making
 * a practice sound and that it is playing, and never its side: the side is known here only from
 * the order of the roll call. The house ignores an answer that comes before a practice sound can
 * be answered, so the side is pressed until the house has taken the answer and said who it was.
 */
export async function answerRollCall(
  page: Page,
  turns: readonly RollCallTurn[],
  byTouch: boolean,
): Promise<void> {
  const soundLine = page.locator(".visit-practice-sound");
  for (const { roomId, side } of turns) {
    await expect(page.locator(".room-intro")).toHaveText(
      creatureIntroLine(roomId),
      { timeout: 20_000 },
    );
    await expect(soundLine).toBeVisible({ timeout: 20_000 });
    await expect(async () => {
      await answerSide(page, side, byTouch);
      await expect(soundLine).toBeHidden({ timeout: 300 });
    }).toPass({ timeout: 10_000, intervals: [50] });
    await expect(page.locator(".visit-caption")).toHaveText(
      rollCallCaughtLine(roomId),
    );
  }
}
