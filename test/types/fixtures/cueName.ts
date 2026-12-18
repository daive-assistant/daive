import { Effect } from "effect"
import { defineCue, step } from "../../../packages/sdk/src/sandbox/index.ts"

/** The plugin's cues, by name. */
const cues = {
  incidentOpened: defineCue({
    name: "incident-opened",
    description: "An incident opens",
    run: () => Effect.void,
  }),
}

/** A scripted step that waits for a cue, its name mistyped. */
export const waits = step.waitCue(cues.incidentOpend)
