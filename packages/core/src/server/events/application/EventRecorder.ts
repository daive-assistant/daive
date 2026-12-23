import {
  CUSTOM_OWNER,
  CustomEventsMessages,
  customEventName,
  type Dispatched,
  type EventData,
  type EventScope,
  type EventSource,
  eventInputIssues,
  eventInputWords,
  Refused,
  type Trust,
} from "@daive/sdk/contracts"
import { Context, Effect, Layer, Option, Stream } from "effect"
import { EventKinds } from "./EventKinds.ts"
import { Events } from "./Events.ts"

/** An event of mine to record, with what only who records it knows: never the event's own words. */
export interface EventToRecord {
  /** `build_finished`, or its whole name, `custom.build_finished`. */
  readonly name: string
  readonly inputs: EventData
  /** Recorded once for it, however many times it is asked. */
  readonly key?: string | undefined
  readonly source: EventSource
  readonly trust: Trust
  /** Where it happened: the chain of reactions it is part of, which the guards of the rules read. */
  readonly scope: EventScope
}

/**
 * `record-event(name, inputs)`: the one door by which a script, a workflow or Claude in a session
 * records an event of mine. Refused, with why, for a name no file of mine declares (one of Daive's
 * or of a plugin's among them), and for data that is not exactly its fields.
 */
export class EventRecorder extends Context.Service<
  EventRecorder,
  {
    readonly record: (event: EventToRecord) => Effect.Effect<Dispatched, Refused>
    /** What `record` would refuse, with nothing recorded: gives the event's whole name. */
    readonly check: (
      event: Pick<EventToRecord, "name" | "inputs">,
    ) => Effect.Effect<string, Refused>
  }
>()("@daive/core/server/events/EventRecorder") {
  static readonly layer = Layer.effect(
    EventRecorder,
    Effect.gen(function* () {
      const events = yield* Events
      const kinds = yield* EventKinds

      /** The names of my events, as a refusal lists them. */
      const mine = Effect.map(Stream.runHead(kinds.changes), (all) =>
        Option.getOrElse(all, () => [])
          .filter((kind) => kind.owner === CUSTOM_OWNER)
          .map((kind) => kind.name)
          .join(", "),
      )

      const check = Effect.fn("events.EventRecorder.check")(function* (
        event: Pick<EventToRecord, "name" | "inputs">,
      ) {
        const asked = event.name.trim()
        const name = customEventName(asked)
        const kind = yield* kinds.find(name)
        if (kind === null) {
          return yield* new Refused({
            message:
              (yield* kinds.find(asked)) === null
                ? CustomEventsMessages.text("record.unknown", { name: asked, names: yield* mine })
                : CustomEventsMessages.text("record.notMine", { name: asked }),
          })
        }
        const issues = eventInputIssues(kind, event.inputs)
        if (issues.length > 0) {
          return yield* new Refused({
            message: CustomEventsMessages.text("record.fields", {
              name,
              problems: eventInputWords(issues),
            }),
            issues,
          })
        }
        return name
      })

      const record = Effect.fn("events.EventRecorder.record")(function* (event: EventToRecord) {
        return yield* events.dispatch({
          name: yield* check(event),
          data: event.inputs,
          source: event.source,
          trust: event.trust,
          key: event.key,
          scope: event.scope,
        })
      })

      return EventRecorder.of({ record, check })
    }),
  )
}
