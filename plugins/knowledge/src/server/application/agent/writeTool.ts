import type { Text, Value } from "@daive/sdk/contracts"
import {
  Catalog,
  OperationFailed,
  PluginSettings,
  Redactor,
  type SessionCall,
  SessionTools,
} from "@daive/sdk/server"
import { Effect, type Scope } from "effect"
import { KnowledgeMessages as M } from "../../../messages.ts"
import {
  KnowledgePlugin,
  type WrittenRelation,
  type WrittenSummary,
  type WrittenThing,
} from "../../../shared/index.ts"
import type { Base, OntologyFile } from "../../ports.ts"
import type { English } from "./english.ts"
import type { Inbox } from "./inbox.ts"
import { planWrite, type WriteArgs, type WritePlan, writingOf } from "./plan.ts"

/**
 * `knowledge_write`, the one tool that writes in Neo4j. It asks me on a card of exactly what will
 * be written, but where I let Claude write alone (`writesAlone`, my setting, which no project
 * fixes): the origin of my Neo4j. A dry run holds it there too.
 */
export const registerWriteTool = (parts: {
  readonly file: OntologyFile
  readonly base: Base
  readonly inbox: Inbox
  readonly english: English
}): Effect.Effect<void, never, SessionTools | Catalog | PluginSettings | Redactor | Scope.Scope> =>
  Effect.gen(function* () {
    const { file, base, inbox, english } = parts
    const tools = yield* SessionTools
    const catalog = yield* Catalog
    const settings = yield* PluginSettings
    const { scrub } = yield* Redactor
    /** What each card showed, by the very arguments its handler gets: that is what is written. */
    const shown = new WeakMap<WriteArgs, WritePlan>()

    /** Whether I let Claude write where the base is now. */
    const isAlone = Effect.gen(function* () {
      const { writesAlone } = yield* settings.read(KnowledgePlugin.settings)
      return writesAlone.includes(yield* base.origin)
    })

    const plan = (args: WriteArgs, call: SessionCall) =>
      Effect.gen(function* () {
        yield* inbox.neverTake(call.session.id)
        const ontology = yield* Effect.mapError(file.usable, ({ message }) => ({
          message: `There is no ontology to write by: ${english.say(message)}`,
        }))
        const item = args.item === undefined ? null : yield* inbox.find(args.item)
        if (args.item !== undefined && item === null) {
          return yield* Effect.fail({
            message: `${args.item} does not wait in the inbox: write before you take it out, or leave item out.`,
          })
        }
        return yield* planWrite({
          args: yield* scrubbedArgs(args, scrub),
          ontology,
          base,
          english,
          writing: writingOf(item, call.session),
        }).pipe(Effect.provideService(Catalog, catalog))
      })

    yield* tools.register(KnowledgePlugin.tools.write, {
      offered: true,
      label: M.text("tool.write"),
      confirm: {
        acts: true,
        when: (_, call) => Effect.map(isAlone, (alone) => call.session.grant.shadow || !alone),
        preview: (args, call) =>
          Effect.gen(function* () {
            const planned = yield* Effect.mapError(
              plan(args, call),
              ({ message }) =>
                new OperationFailed({ message: M.text("agent.write.refused"), reason: message }),
            )
            shown.set(args, planned)
            const { writing, changes, text, removed } = planned
            const count = (label: Text, n: number) => (n === 0 ? [] : [{ label, value: String(n) }])
            return {
              operation: KnowledgePlugin.tools.write.fullName,
              label: M.text("agent.write.title"),
              target: null,
              text,
              plain: true,
              facts: [
                { label: M.text("agent.write.where"), value: yield* base.origin },
                ...(writing.source === null
                  ? []
                  : [
                      {
                        label: M.text(
                          writing.trust === "outside" ? "agent.write.outside" : "agent.write.from",
                        ),
                        value: writing.source,
                      },
                    ]),
                ...count(M.text("agent.write.adds"), changes.things.length),
                ...count(M.text("agent.write.relates"), changes.relations.length),
                ...count(M.text("agent.write.removes"), removed),
              ],
            }
          }),
        allow: M.text("agent.write.allow"),
        deny: M.text("agent.write.deny"),
      },
      handler: (args, call) =>
        Effect.gen(function* () {
          const asked = call.asked === true ? shown.get(args) : undefined
          // Without my yes, only where I let it: I may have changed my mind meanwhile.
          if (asked === undefined && !(yield* isAlone)) {
            return yield* Effect.fail({
              message: "The person was not asked: nothing was written. Call again.",
            })
          }
          const { writing, changes } = asked ?? (yield* plan(args, call))
          const { batch, ids, relations } = yield* Effect.mapError(
            base.write(writing, changes),
            ({ reason }) => ({ message: reason }),
          )
          return {
            written: batch.id,
            things: ids,
            relations: relations.map(({ id, name }) => ({ id, name })),
          }
        }),
    })
  })

type Scrub = (text: string) => Effect.Effect<string>

/** What a call says, without a secret in it: the base outlives the vault, and others may read it. */
const scrubbedArgs = (args: WriteArgs, scrub: Scrub): Effect.Effect<WriteArgs> => {
  const maybe = (text: string | undefined) =>
    text === undefined ? Effect.succeed(undefined) : scrub(text)
  return Effect.gen(function* () {
    const things = yield* Effect.forEach(args.things ?? [], (one: WrittenThing) =>
      Effect.gen(function* () {
        const text = yield* maybe(one.text)
        const summary = yield* maybe(one.summary)
        return {
          ...one,
          title: yield* scrub(one.title),
          quote: yield* scrub(one.quote),
          ...(text === undefined ? {} : { text }),
          ...(summary === undefined ? {} : { summary }),
          ...(one.fields === undefined ? {} : { fields: yield* scrubbedFields(one.fields, scrub) }),
        }
      }),
    )
    const relations = yield* Effect.forEach(args.relations ?? [], (one: WrittenRelation) =>
      Effect.map(scrub(one.quote), (quote) => ({ ...one, quote })),
    )
    const summaries = yield* Effect.forEach(args.summaries ?? [], (one: WrittenSummary) =>
      Effect.map(scrub(one.summary), (summary) => ({ ...one, summary })),
    )
    return { ...args, things, relations, summaries }
  })
}

/** The values of fields: a text, or a list of them, as an ontology allows. */
const scrubbedFields = (
  fields: Readonly<Record<string, Value>>,
  scrub: Scrub,
): Effect.Effect<Record<string, Value>> => {
  const one = (value: Value): Effect.Effect<Value> =>
    typeof value === "string"
      ? scrub(value)
      : Array.isArray(value)
        ? Effect.forEach(value, one)
        : Effect.succeed(value)
  return Effect.map(
    Effect.forEach(Object.entries(fields), ([name, value]) =>
      Effect.map(one(value), (clean) => [name, clean] as const),
    ),
    Object.fromEntries,
  )
}
