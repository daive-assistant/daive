import { type ActionKindInfo, perDayOf, type Text, type When } from "@daive/sdk/contracts"
import { ScheduleMessages } from "../../messages.ts"
import { FREQUENCY, NEW_SESSION } from "../../shared/document.ts"

/** The kind of action whose dry runs still run its own code for real. */
const SCRIPT_KIND = "script"

/** The line above Create, and before a schedule is turned on here: how it will start. */
export interface StartLine {
  readonly text: Text
  /** It cannot be created as it is. */
  readonly blocks: boolean
  /** Too frequent for a new session: the line links to a new agent (« Make it an agent »). */
  readonly makeAgent?: true
  /** A script's dry run: what it does not hold, from its kind (« What is not held? »). */
  readonly notHeld?: Text
}

/**
 * How a schedule of `action` at `when` starts, by what its kind can do (screen 2): too frequent
 * first, then a dry run when its kind runs as one (a script says its own code runs for real), else
 * it asks me first. `kind` `null`: not known now. Pure.
 */
export const startLineOf = (
  action: string,
  kind: ActionKindInfo | null,
  when: When | null,
  zone: string,
): StartLine => {
  if (when === null) return { text: ScheduleMessages.text("start.noWhen"), blocks: true }
  if (when._tag === "Once") return { text: ScheduleMessages.text("start.once"), blocks: false }
  const perDay = perDayOf(when, zone)
  if (action === NEW_SESSION && perDay > FREQUENCY.newSession) {
    return { text: ScheduleMessages.text("issue.tooOftenSession"), blocks: true, makeAgent: true }
  }
  if (kind?.alwaysOpensSession === true && perDay > FREQUENCY.opensClaude) {
    return { text: ScheduleMessages.text("issue.tooOftenClaude"), blocks: true }
  }
  if (kind?.dryRuns === true) {
    if (kind.kind !== SCRIPT_KIND) {
      return { text: ScheduleMessages.text("start.dryRun"), blocks: false }
    }
    const notHeld = kind.dryRunNotice?.before
    return {
      text: ScheduleMessages.text("start.dryRunScript"),
      blocks: false,
      ...(notHeld === undefined ? {} : { notHeld }),
    }
  }
  return { text: ScheduleMessages.text("start.ask"), blocks: false }
}
