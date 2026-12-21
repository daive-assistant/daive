import type { NotificationLevel } from "@daive/sdk/contracts"
import { event, field, notice } from "@daive/sdk/plugin"
import { LinearMessages as M } from "../messages.ts"
import { DRIFT_FIELDS, STATE_TYPES } from "./model.ts"

/** A notice the messages name (`notice.<name>` and `notice.<name>.help`). */
type NoticeName = Parameters<typeof M.text>[0] extends infer K
  ? K extends `notice.${infer N}.help`
    ? N
    : never
  : never

/** The notice of the event `name`, at `level`: its name and line in Settings › Notifications. */
const told = (name: NoticeName, level: NotificationLevel) => ({
  level,
  label: M.text(`notice.${name}`),
  help: M.text(`notice.${name}.help`),
})

/**
 * What happens to an issue, as the plugin records it (`linear.issue.<name>`, always about the
 * entity `issue`): references and states only, never a title or a description, since the journal
 * may show on a locked screen. Five tell me with a notice of their own name; the other three are
 * recorded only, for the rules.
 */
export const EVENTS = {
  issue: {
    assigned: event({
      label: M.text("event.assigned"),
      description: "An issue was assigned to me in Linear.",
      notice: told("assigned", "attention"),
    }),
    unblocked: event({
      label: M.text("event.unblocked"),
      description: "The last open blocker of one of my issues closed.",
      notice: told("unblocked", "success"),
    }),
    mentioned: event({
      label: M.text("event.mentioned"),
      description: "Someone mentioned me on an issue, in its description or in a comment.",
      notice: told("mentioned", "attention"),
    }),
    commented: event({
      label: M.text("event.commented"),
      description:
        "Someone commented on an issue I follow, or replied to a comment of mine. Its key is Linear's notification.",
      notice: told("commented", "attention"),
    }),
    changedUnderWork: event({
      label: M.text("event.changedUnderWork"),
      description:
        "Linear changed an issue while an agent works on it: the fields that moved (state, assignee, title, description, priority), never their text.",
      fields: { fields: field.list(field.choice(DRIFT_FIELDS)) },
      notice: told("changedUnderWork", "attention"),
    }),
    stateChanged: event({
      label: M.text("event.stateChanged"),
      description:
        "An issue changed state in Linear: the type of the state it left and of the one it reached. Recorded only: no notification of its own.",
      fields: { from: field.choice(STATE_TYPES), to: field.choice(STATE_TYPES) },
    }),
    completed: event({
      label: M.text("event.completed"),
      description: "An issue was completed in Linear. Recorded only: no notification of its own.",
    }),
    canceled: event({
      label: M.text("event.canceled"),
      description: "An issue was canceled in Linear. Recorded only: no notification of its own.",
    }),
  },
}

/** The name of an event about an issue (`changedUnderWork`). */
export type EventName = keyof typeof EVENTS.issue

/**
 * The notices told without an event of their own: what is left to tell once a read told five
 * (`12 more issues changed`).
 */
export const NOTICES = {
  more: notice({
    level: "info",
    label: M.text("notice.more"),
    help: M.text("notice.more.help"),
  }),
}
