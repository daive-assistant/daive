import { Schema } from "effect"
import { Value } from "../values/Value.ts"

/** The core's tools for the events I write, as a session calls them. */
export const LIST_EVENTS_TOOL_NAME = "core_list_events"
export const RECORD_EVENT_TOOL_NAME = "core_record_event"

export const ListEventsParameters = Schema.Struct({})
export type ListEventsParameters = typeof ListEventsParameters.Type

export const RecordEventParameters = Schema.Struct({
  name: Schema.String.annotate({
    description: `The event, as ${LIST_EVENTS_TOOL_NAME} names it, e.g. custom.build_finished.`,
  }),
  inputs: Schema.optionalKey(
    Schema.Record(Schema.String, Value).annotate({
      description: "Its data, by the names of its fields; left out for an event that has none.",
    }),
  ),
})
export type RecordEventParameters = typeof RecordEventParameters.Type
