export interface JournalEntry {
  readonly visit: string;
  readonly sequence: number;
  readonly kind: string;
  readonly at: string;
  readonly elapsedMs: number;
  readonly detail: unknown;
}

/** Shared by the offline queue and the dev server; only a generated visit ID
 * and a positive sequence may name files. */
export function isJournalEntry(value: unknown): value is JournalEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<JournalEntry>;
  return (
    typeof entry.visit === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{32}$/.test(
      entry.visit,
    ) &&
    typeof entry.sequence === "number" &&
    Number.isSafeInteger(entry.sequence) &&
    entry.sequence > 0 &&
    typeof entry.kind === "string" &&
    typeof entry.at === "string" &&
    typeof entry.elapsedMs === "number" &&
    Number.isFinite(entry.elapsedMs)
  );
}
