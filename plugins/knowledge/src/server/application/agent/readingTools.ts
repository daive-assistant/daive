import type { Refused } from "@daive/sdk/contracts"
import { Redactor, type SessionCall, SessionTools } from "@daive/sdk/server"
import { Effect, type Scope } from "effect"
import { KnowledgeMessages as M } from "../../../messages.ts"
import { CONTRADICTS, KnowledgePlugin, LIMITS } from "../../../shared/index.ts"
import type { Base, OntologyFile } from "../../ports.ts"
import type { English } from "./english.ts"
import type { Feed } from "./feeding.ts"
import type { Inbox } from "./inbox.ts"
import { answer, relationLine, rowLine, thingLine, trustOfAll } from "./words.ts"

/**
 * The tools every session has: they read the base, and `remember` leaves a note for the agent that
 * writes it. When the base is not there they say so, as an answer: the session goes on without it.
 */

const LEAD = "What Claude wrote is a lead to check, not a proof."

/** What the person does for the notes to be read, by why nothing reads them (`Feed.idle`). */
const TO_READ_THEM = {
  unset:
    "No agent reads the notes yet. Tell the person: on the Knowledge page, under Feeding, « Set up » picks the agent that writes the base, or makes one.",
  paused:
    "The person paused the agent that reads the notes. Tell them: on the Knowledge page, under Feeding, « Change » ends the pause.",
  unfit:
    "The agent that reads the notes cannot start. Tell the person: on the Knowledge page, under Feeding, « Change » picks another one.",
} as const

export const registerReadingTools = (parts: {
  readonly file: OntologyFile
  readonly base: Base
  readonly inbox: Inbox
  readonly feeding: Pick<Feed, "idle">
  readonly english: English
}): Effect.Effect<void, never, SessionTools | Redactor | Scope.Scope> =>
  Effect.gen(function* () {
    const { file, base, inbox, feeding, english } = parts
    const tools = yield* SessionTools
    const redactor = yield* Redactor
    const scrubbed = (lines: ReadonlyArray<string>) => redactor.scrub(lines.join("\n"))

    const absent = ({ message }: Refused) =>
      `The project's knowledge base cannot be used now: ${english.say(message)} Go on without it.`

    yield* tools.register(KnowledgePlugin.tools.ontology, {
      everywhere: true,
      offered: true,
      label: M.text("tool.ontology"),
      handler: () =>
        Effect.gen(function* () {
          const { types, relations } = yield* file.usable
          // Without Neo4j the types still say what there is to write.
          const counts = yield* Effect.orElseSucceed(base.counts, () => null)
          const count = (all: Readonly<Record<string, number>> | undefined, name: string) =>
            all === undefined ? {} : { count: all[name] ?? 0 }
          return {
            types: types.map(({ name, description, fields, from }) => ({
              name,
              description,
              ...(from === undefined || from.length === 0
                ? {
                    fields: (fields ?? []).map((field) => ({
                      name: field.name,
                      type: field.type,
                      required: field.required !== false,
                      description: field.description,
                    })),
                  }
                : { fromTheirTools: from }),
              ...count(counts?.types, name),
            })),
            relations: [
              ...relations.map(({ name, description, from, to }) => ({
                name,
                description,
                from,
                to,
                ...count(counts?.relations, name),
              })),
              {
                name: CONTRADICTS,
                description: "Does not agree with that thing. From any type to any.",
                ...count(counts?.relations, CONTRADICTS),
              },
            ],
            ...(counts === null ? { note: "The base itself cannot be reached now." } : {}),
          }
        }).pipe(Effect.catch((refused) => Effect.succeed(absent(refused)))),
    })

    yield* tools.register(KnowledgePlugin.tools.search, {
      everywhere: true,
      offered: true,
      trust: "team",
      label: M.text("tool.search"),
      handler: ({ about, type }, call) =>
        Effect.gen(function* () {
          const { things, meaning } = yield* base.search({
            words: about,
            type: type ?? null,
            limit: LIMITS.search,
          })
          const by = meaning ? "" : " Searched by words alone: try the ones the text would hold."
          if (things.length === 0) return `Nothing in the knowledge base is about this.${by}`
          return yield* answer(
            `${things.length} found, the closest first. ${LEAD}${by} Read one whole with ${KnowledgePlugin.tools.around.fullName}.`,
            yield* scrubbed(things.map(rowLine)),
            trustOfAll(things),
            call,
          )
        }).pipe(Effect.catch((refused) => Effect.succeed(absent(refused)))),
    })

    yield* tools.register(KnowledgePlugin.tools.around, {
      everywhere: true,
      offered: true,
      trust: "team",
      label: M.text("tool.around"),
      handler: ({ thing: end, steps }, call) =>
        Effect.gen(function* () {
          const id = yield* base.find(end)
          const thing = id === null ? null : yield* base.thing(id)
          if (thing === null) {
            return `The knowledge base has no thing « ${end} »: search for it by what it is about.`
          }
          const { things, relations, cut } = yield* base.around(thing.id, steps ?? 1)
          const others = things.filter((one) => one.id !== thing.id)
          return yield* answer(
            `${LEAD}${cut ? ` It is related to more than the ${things.length} things given here.` : ""}`,
            yield* scrubbed([
              thingLine(thing),
              ...(others.length === 0 ? [] : ["", "Around it:", ...others.map(rowLine)]),
              ...(relations.length === 0
                ? []
                : ["", "Relations, by the ids of the things:", ...relations.map(relationLine)]),
            ]),
            trustOfAll([thing, ...things, ...relations]),
            call,
          )
        }).pipe(Effect.catch((refused) => Effect.succeed(absent(refused)))),
    })

    yield* tools.register(KnowledgePlugin.tools.query, {
      everywhere: true,
      offered: true,
      // What a free query gives back says nothing of who wrote it.
      trust: "outside",
      label: M.text("tool.query"),
      handler: ({ cypher }, call) =>
        Effect.gen(function* () {
          const { columns, rows, cut } = yield* Effect.mapError(
            base.query(cypher),
            ({ reason }) => ({
              message: reason,
            }),
          )
          if (rows.length === 0) return "No row."
          return yield* answer(
            `${rows.length} rows${cut ? ", more were left out" : ""}. ${LEAD}`,
            yield* scrubbed([JSON.stringify(columns), ...rows.map((row) => JSON.stringify(row))]),
            "outside",
            call,
          )
        }),
    })

    /** Why a session may leave no note, `null` when it may. */
    const holdsNote = ({ session }: SessionCall) =>
      Effect.gen(function* () {
        if (session.grant.shadow) return "This is a dry run: the note was not kept."
        // The agent that writes the base would only wake itself.
        if (yield* inbox.isOwn(session)) {
          return `You write the base yourself: use ${KnowledgePlugin.tools.write.fullName}. The note was not kept.`
        }
        if (yield* inbox.isLeftOut(session)) {
          return "The person keeps what is said in this folder out of the knowledge base: the note was not kept."
        }
        return null
      })

    yield* tools.register(KnowledgePlugin.tools.remember, {
      everywhere: true,
      offered: true,
      label: M.text("tool.remember"),
      handler: ({ note, about }, call) =>
        Effect.gen(function* () {
          const held = yield* holdsNote(call)
          if (held !== null) return held
          const kept = yield* inbox.keep({
            text: note,
            about: about ?? [],
            session: call.session.id,
            outside: call.session.readOutside,
          })
          const idle = yield* feeding.idle
          if (kept) {
            return idle === null
              ? "Kept: the agent that writes the knowledge base will put it in its place."
              : `Kept, but it only waits. ${TO_READ_THEM[idle]}`
          }
          return `Too many notes wait already: this one was not kept. ${
            idle === null
              ? "The agent reads them run after run: one may wait for the person's go-ahead, in Runs. Tell them, and leave it again once fewer wait."
              : TO_READ_THEM[idle]
          }`
        }),
    })
  })
