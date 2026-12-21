import { Schema } from "effect"

/**
 * The core's tools of a session that find and launch my actions, as the model reads them:
 * `core_find_actions` lists them, `core_launch` drafts a launch I answer on its card.
 */

/** The full name of the core's tool that lists my actions, as a session's spec names it. */
export const FIND_ACTIONS_TOOL_NAME = "core_find_actions"

/** The full name of the core's tool that drafts a launch, as a session's spec names it. */
export const LAUNCH_TOOL_NAME = "core_launch"

/** What Claude gives `find_actions`. */
export const FindActionsParameters = Schema.Struct({
  query: Schema.optionalKey(
    Schema.String.annotate({
      description:
        "Words to look for in the names and descriptions of actions. Leave it out to list them.",
    }),
  ),
})
export type FindActionsParameters = typeof FindActionsParameters.Type

/** What Claude gives `launch`. */
export const LaunchParameters = Schema.Struct({
  action: Schema.String.annotate({
    description: "The action as core_find_actions names it, e.g. script:summarize.",
  }),
  targets: Schema.optionalKey(
    Schema.Array(Schema.String).annotate({
      description:
        "References or URLs of what it works on, e.g. team/api!42. Several start one run each, 12 at most.",
    }),
  ),
  inputs: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Json).annotate({ description: "Its inputs by name." }),
  ),
  why: Schema.String.annotate({
    description: "One short sentence for the person: why launch this now.",
  }),
  wait: Schema.optionalKey(
    Schema.Number.annotate({
      description: "Seconds to wait for the end once launched, 0 to 90. Default 30.",
    }),
  ),
})
export type LaunchParameters = typeof LaunchParameters.Type
