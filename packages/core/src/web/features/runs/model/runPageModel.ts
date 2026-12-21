/** What the run's page draws under its header and its state banners, in the order it draws it. */
export type RunBodySlot =
  | "results"
  | "output"
  | "page"
  | "conversations"
  | "outputs"
  | "panel"
  | "steps"
  | "log"

/** What the run's action kind says of the page (`ActionLook.runPage`); nothing says the core's. */
export interface RunPageChoice {
  readonly panelFirst?: boolean | undefined
  readonly conversations?: "all" | "latest" | undefined
}

/**
 * The slots of a run's page after its banners. The core's page puts the conversations before the
 * kind's panel; `panelFirst` puts the panel just under the banners, before everything else. A
 * kind without a panel has no `panel` slot: its page stays the core's. Pure.
 */
export const bodyOrderOf = (
  choice: RunPageChoice | undefined,
  hasPanel: boolean,
): ReadonlyArray<RunBodySlot> => {
  const rest: ReadonlyArray<RunBodySlot> = ["results", "output", "page", "conversations", "outputs"]
  const tail: ReadonlyArray<RunBodySlot> = ["steps", "log"]
  if (!hasPanel) return [...rest, ...tail]
  return choice?.panelFirst === true ? ["panel", ...rest, ...tail] : [...rest, "panel", ...tail]
}

/**
 * The sessions of a run whose conversation the page shows: all of them, or with `latest` only the
 * run's latest (the last it opened). Pure.
 */
export const shownSessionsOf = (
  sessions: ReadonlyArray<string>,
  choice: RunPageChoice | undefined,
): ReadonlyArray<string> => (choice?.conversations === "latest" ? sessions.slice(-1) : sessions)
