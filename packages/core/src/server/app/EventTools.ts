import {
  CORE_SOURCE,
  CUSTOM_OWNER,
  CustomEventsMessages,
  EventsMessages,
  LIST_EVENTS_TOOL_NAME,
  ListEventsParameters,
  RECORD_EVENT_TOOL_NAME,
  RecordEventParameters,
  type Refused,
  type Session,
  schemaOfType,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { sessionTool } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"
import { EventKinds, EventRecorder } from "../events/index.ts"
import { RunStore } from "../runs/index.ts"
import { ToolRegistry } from "../sessions/index.ts"

const local = (fullName: string) => fullName.slice("core_".length)

/** The sentences of a refusal, in English: what the model reads. */
const sentences = new CatalogRegistry({ warn: () => undefined })
sentences.register(CustomEventsMessages)
sentences.register(EventsMessages)
const failed = ({ message }: Refused) => ({ message: sentences.render(message, "en") })

/**
 * How Claude records an event of mine in a session (`record-event(name, inputs)`), and reads those
 * there are. It asks me nothing: nothing leaves Daive, and what starts on it is what my automations
 * allow. The core says where it comes from, never Claude: the session, the run it works for with
 * the reactions that led to it, its dry run, and what it read outside.
 */
export const EventTools = Layer.effectDiscard(
  Effect.gen(function* () {
    const registry = yield* ToolRegistry
    const kinds = yield* EventKinds
    const recorder = yield* EventRecorder
    const runs = yield* RunStore

    /** Where an event recorded in `session` happens. */
    const scopeOf = ({ id, run, grant }: Session) =>
      Effect.map(run === null ? Effect.succeed(null) : runs.scopeOf(run), (ofRun) => ({
        ...(ofRun ?? {}),
        session: id,
        ...(grant.shadow ? { shadow: true as const } : {}),
      }))

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: local(LIST_EVENTS_TOOL_NAME),
        label: CustomEventsMessages.text("tool.list"),
        description: `The events of this project you may record with ${RECORD_EVENT_TOOL_NAME}: their names, when each happens, and their data as a JSON Schema.`,
        parameters: ListEventsParameters,
        everywhere: true,
        offered: true,
        trust: "own",
        handler: () =>
          Effect.map(Stream.runHead(kinds.changes), (all) => ({
            events: Option.getOrElse(all, () => [])
              .filter((kind) => kind.owner === CUSTOM_OWNER)
              .map(({ name, description, data }) => ({
                name,
                description,
                inputs: schemaOfType(data),
              })),
          })),
      }),
    )

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: local(RECORD_EVENT_TOOL_NAME),
        label: CustomEventsMessages.text("tool.record"),
        description: `Records that an event of this project happened, with its data: the person's automations may start on it. Only when the person or your instructions ask for it, or what it names really happened. Names and data: ${LIST_EVENTS_TOOL_NAME}. It stays in Daive: nothing is sent outside.`,
        parameters: RecordEventParameters,
        everywhere: true,
        offered: true,
        trust: "own",
        handler: ({ name, inputs }, { session }) =>
          Effect.gen(function* () {
            const { event } = yield* recorder
              .record({
                name,
                inputs: inputs ?? {},
                source: {
                  owner: CORE_SOURCE,
                  session: session.id,
                  href: `/sessions/${session.id}`,
                },
                trust: session.readOutside ? "outside" : "own",
                scope: yield* scopeOf(session),
              })
              .pipe(Effect.mapError(failed))
            return { recorded: event.name, id: event.id }
          }),
      }),
    )
  }),
)
