import {
  type EntityRef,
  type EventKind,
  type EventMatch,
  eventGrammar,
  FiltersMessages,
  parseFilter,
  SessionsMessages,
  SLEEP_LIMITS,
  SLEEP_TOOL_NAME,
  SleepUntilParameters,
  type Text,
} from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { sessionTool } from "@daive/sdk/server"
import { Clock, Effect, Layer, Option, Stream } from "effect"
import { Catalog } from "../catalog/index.ts"
import { EventKinds } from "../events/index.ts"
import { HeldSessions, SLEEP_TEXTS, ToolRegistry } from "../sessions/index.ts"
import { StoreReads } from "../store/index.ts"

/**
 * Claude Code's own wake-ups: they live in its process, which Daive closes once idle, so they die
 * with it (`durable` included). `CronList`, `CronDelete` and `SetGoal` stay free.
 */
export const PROCESS_WAKEUPS: ReadonlyArray<string> = ["ScheduleWakeup", "CronCreate"]

/** The kinds of event the model reads when it named none that exists: 20 at most. */
const KNOWN_AT_MOST = 20

/** The sentences of a refusal, in English: what the model reads. */
const sentences = new CatalogRegistry({ warn: () => undefined })
sentences.register(FiltersMessages)
sentences.register(SessionsMessages)
const english = (text: Text) => sentences.render(text, "en")

/** A failed call, as the model reads it: it can fix its call from the message. */
const fail = (message: string) => Effect.fail({ message })

/**
 * The core's tool `sleep_until` (`core_sleep_until`), given to every session that may sleep
 * (`canSleepOf`; `requestOf` leaves it out otherwise, with its line of instructions). It checks
 * what Claude asked against what Daive knows: the deadline, the event's name (its kind declared),
 * what it is about (a target the catalog reads in the text, of the kind the event happens to) and
 * whether the store still follows it (`StoreReads.get`: a row is kept only while a source holds it),
 * the filter on its fields (`eventGrammar`). Then `HeldSessions.sleep` arms it, or says why not.
 * Claude Code's own wake-ups are refused where it is given (`PROCESS_WAKEUPS`).
 */
export const SessionSleepTool = Layer.effectDiscard(
  Effect.gen(function* () {
    const registry = yield* ToolRegistry
    const sessions = yield* HeldSessions
    const kinds = yield* EventKinds
    const catalog = yield* Catalog
    const stores = yield* StoreReads

    /** Every kind declared now. */
    const declared = Stream.runHead(kinds.changes).pipe(
      Effect.map(Option.getOrElse((): ReadonlyArray<EventKind> => [])),
    )

    /** Whether the store keeps the row `ref` now: a kind no store declares says nothing. */
    const followed = (ref: EntityRef) =>
      Effect.gen(function* () {
        const found = yield* stores.get(ref.kind, ref.id)
        if (Option.isSome(found)) return true
        const number = Number(ref.id)
        if (!Number.isInteger(number)) return false
        return Option.isSome(yield* stores.get(ref.kind, number))
      }).pipe(Effect.orElseSucceed(() => true))

    // A session that may sleep reads why its own wake-ups are refused, and what to call instead.
    yield* registry.registerRedirect("core", {
      tools: PROCESS_WAKEUPS,
      say: (given) => (given.has(SLEEP_TOOL_NAME) ? SLEEP_TEXTS.redirected : null),
    })

    yield* registry.register(
      "core",
      sessionTool({
        name: "sleep_until",
        description:
          "Stop working until something happens, instead of polling or waiting in a shell. Ends your turn cheaply: " +
          "Daive closes this process and wakes you up with a message when the event happens, or after `minutes` at the latest. " +
          "Call it last, then end your turn. Not while background tasks run: they wake you already. " +
          "Prefer it to ScheduleWakeup, CronCreate and `sleep`, which die with the process.",
        parameters: SleepUntilParameters,
        everywhere: true,
        trust: "own",
        handler: (args, call) =>
          Effect.gen(function* () {
            if (
              !Number.isInteger(args.minutes) ||
              args.minutes < SLEEP_LIMITS.minMinutes ||
              args.minutes > SLEEP_LIMITS.maxMinutes
            ) {
              return yield* fail(
                SLEEP_TEXTS.minutes(SLEEP_LIMITS.minMinutes, SLEEP_LIMITS.maxMinutes),
              )
            }
            let until: EventMatch | null = null
            let about: string | null = null
            let unfollowed: string | null = null
            const name = args.event?.trim() ?? ""
            if (name !== "") {
              const kind = yield* kinds.find(name)
              const text = args.about?.trim() ?? ""
              const targets = text === "" ? [] : yield* catalog.parse(text)
              if (kind === null) {
                const of = targets[0]?.ref.kind ?? null
                const about = (yield* declared).filter((one) => of === null || one.entity === of)
                // Those of the plugin it named first, when it has some.
                const owner = `${name.split(".")[0]}.`
                const near = about.filter((one) => one.name.startsWith(owner))
                const known = (near.length > 0 ? near : about)
                  .map((one) => one.name)
                  .slice(0, KNOWN_AT_MOST)
                return yield* fail(SLEEP_TEXTS.unknownEvent(name, known, of))
              }
              let entity: EntityRef | null = null
              if (text !== "") {
                const target = targets.find(
                  (one) => kind.entity === undefined || one.ref.kind === kind.entity,
                )
                if (target === undefined) {
                  return yield* fail(
                    targets.length > 0 && kind.entity !== undefined
                      ? SLEEP_TEXTS.notAbout(kind.name, kind.entity)
                      : SLEEP_TEXTS.nothingCalled(text),
                  )
                }
                entity = target.ref
                about = target.label
                if (!(yield* followed(target.ref))) unfollowed = target.label
              }
              const where = args.where?.trim() ?? ""
              const grammar = eventGrammar(kind)
              const parsed = parseFilter(grammar, where)
              if (parsed._tag === "Error") {
                return yield* fail(
                  SLEEP_TEXTS.unreadableFilter(
                    english(parsed.error.message),
                    grammar.fields.map((field) => field.name),
                  ),
                )
              }
              until = { name: kind.name, entity, where }
            }
            const outcome = yield* sessions
              .sleep(call.session.id, {
                minutes: args.minutes,
                until,
                about,
                since: args.since ?? "turn",
                note: args.note,
              })
              .pipe(Effect.mapError((refused) => ({ message: english(refused.message) })))
            const now = yield* Clock.currentTimeMillis
            switch (outcome._tag) {
              case "Armed":
                return (
                  SLEEP_TEXTS.armed({
                    event: until?.name ?? null,
                    about,
                    inMs: outcome.sleep.deadline - now,
                  }) + (unfollowed === null ? "" : SLEEP_TEXTS.notFollowed(unfollowed))
                )
              case "Background":
                return yield* fail(SLEEP_TEXTS.background)
              case "InARow":
                return yield* fail(SLEEP_TEXTS.inARow(outcome.count))
              case "Happened":
                return SLEEP_TEXTS.happened(now - outcome.at, outcome.facts)
            }
          }),
      }),
    )
  }),
)
