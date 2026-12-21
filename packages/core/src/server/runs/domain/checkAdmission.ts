import type { Behind } from "@daive/sdk/contracts"

/** What decides whether the checks of a run run, read as its check phase begins. */
export interface CheckStart {
  /** Who is behind what its body was given: `nobody` for a plugin's Resume, even of my run. */
  readonly behind: Behind
  /** My gesture on this very run (`Grant.gesture`): my launch, my go-ahead. */
  readonly gesture: boolean
  /** It is a step of another run: what its parent launched is never my gesture. */
  readonly step: boolean
  /** It read text written by others (`Run.readOutside`). */
  readonly readOutside: boolean
  /** A session of the run or of its steps is in `auto`: Claude could already run anything there. */
  readonly auto: boolean
  /** Every one of its commands is approved for its workspace (`check-approvals.json`). */
  readonly approved: boolean
}

/**
 * What the check phase does:
 * - `run`: its commands run; `record`, my launch approves them for its workspace.
 * - `ask`: a card waits for my yes. `outside`: it read text written by others, and the checks run
 *   the code Claude wrote after it; my yes holds for this run alone. `unapproved`: I never
 *   approved them for this workspace; my yes approves them. My no: `skipped`.
 */
export type CheckAdmission =
  | { readonly _tag: "run"; readonly record: boolean }
  | { readonly _tag: "ask"; readonly why: "outside" | "unapproved" }

/**
 * The admission of a run's checks, in this order:
 * 1. after text written by others, with no session of the run or its steps in `auto`: ask;
 * 2. I am behind it: run, and approve its commands when it is my gesture on a run that is no step;
 * 3. a rule or nobody: run when every command is approved for its workspace, else ask.
 *
 * What I approve is the command in that workspace, not the code it runs: that code changes with
 * every commit, as when I type it. Pure.
 */
export const checkAdmissionOf = (start: CheckStart): CheckAdmission => {
  if (start.readOutside && !start.auto) return { _tag: "ask", why: "outside" }
  if (start.behind === "me") return { _tag: "run", record: start.gesture && !start.step }
  return start.approved ? { _tag: "run", record: false } : { _tag: "ask", why: "unapproved" }
}
