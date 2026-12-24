import { event, field } from "@daive/sdk/plugin"
import { KnowledgeMessages as M } from "../messages.ts"

/** What the plugin records: a rule feeds the base on it. */
export const EVENTS = {
  /** Something new waits in the inbox: a session that ended, a change that was closed, a note. */
  arrived: event({
    label: M.text("event.arrived"),
    description:
      "Something new waits in the inbox of the knowledge base: a session that ended, an issue or a change that was closed, a note to remember. Data: what (session, target or note), waiting (how many wait).",
    fields: { what: field.choice(["session", "target", "note"]), waiting: field.number() },
  }),
}
