import { CORE_SOURCE, DaveMessages, type Refused, Value } from "@daive/sdk/contracts"
import { OperationFailed, sessionTool } from "@daive/sdk/server"
import { Effect, Layer, Schema } from "effect"
import { englishReader } from "../../runs/index.ts"
import { ToolRegistry } from "../../sessions/index.ts"
import { coreTool, DAVE_TOOLS, linkOf } from "../domain/instructions.ts"
import { CraftRegistry, type OwnedCraft } from "./CraftRegistry.ts"
import { onlyDave } from "./onlyDave.ts"

const KIND = Schema.String.annotate({
  description: `The kind, as ${DAVE_TOOLS.guide} names it, e.g. core.schema.`,
})
const NAME = Schema.String.annotate({ description: "Its name among those of its kind." })

/** Where Dave writes one: its files, or the tool that saves it. */
const placeOf = (craft: OwnedCraft) =>
  "folder" in craft
    ? { folder: craft.folder, files: craft.files }
    : { savedBy: coreTool(DAVE_TOOLS.save) }

/**
 * The tools Dave has on what I make: what kinds there are and how each is written, those I have,
 * what is wrong with one, and its removal, which asks me on a card. Dave writes the files itself.
 */
export const CraftToolsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const registry = yield* ToolRegistry
    const crafts = yield* CraftRegistry
    const { englishOf } = englishReader()
    const told = ({ message }: Refused) => ({ message: englishOf(message) })

    const kindOf = (id: string) =>
      Effect.flatMap(crafts.list, (all): Effect.Effect<OwnedCraft, { message: string }> => {
        const found = all.find((one) => one.id === id)
        return found === undefined
          ? Effect.fail({
              message: `There is no kind "${id}". Those there are: ${all.map((one) => one.id).join(", ")}.`,
            })
          : Effect.succeed(found)
      })

    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.guide,
        label: DaveMessages.text("tool.guide"),
        description:
          'What the person can make in this Daive, and how. Without "kind": every kind, what it is for, its folder and how its files are laid out. With one: its whole reference, to read before you write a file of it. Reads only.',
        parameters: Schema.Struct({ kind: Schema.optionalKey(KIND) }),
        refuse: onlyDave,
        handler: ({ kind }) =>
          kind === undefined
            ? Effect.map(crafts.list, (all) => ({
                kinds: all.map((craft) => ({
                  kind: craft.id,
                  description: craft.description,
                  ...placeOf(craft),
                })),
              }))
            : Effect.gen(function* () {
                const craft = yield* kindOf(kind)
                return {
                  kind: craft.id,
                  ...placeOf(craft),
                  tools: craft.tools ?? [],
                  reference: yield* craft.reference,
                }
              }),
      }),
    )
    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.list,
        label: DaveMessages.text("tool.list"),
        description:
          'What the person already made: each with its name, its page, how many problems it has, and what waits for the person ("waits"). Of one kind, or of all. Reads only.',
        parameters: Schema.Struct({ kind: Schema.optionalKey(KIND) }),
        refuse: onlyDave,
        handler: ({ kind }) =>
          Effect.gen(function* () {
            const wanted = kind === undefined ? yield* crafts.list : [yield* kindOf(kind)]
            return {
              made: yield* Effect.forEach(wanted, (craft) =>
                Effect.map(craft.list, (items) => ({
                  kind: craft.id,
                  items: items.map(({ route, problems, ...item }) => ({
                    ...item,
                    problems: problems.length,
                    page: linkOf(route),
                  })),
                })),
              ),
            }
          }),
      }),
    )
    const itemOf = (kind: string, name: string) =>
      Effect.gen(function* () {
        const craft = yield* kindOf(kind)
        const item = (yield* craft.list).find((one) => one.name === name)
        if (item === undefined) {
          return yield* Effect.fail({ message: `There is no ${kind} named "${name}".` })
        }
        return { craft, item }
      })
    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.check,
        label: DaveMessages.text("tool.check"),
        description:
          "Reads one thing again from its files and says what is wrong with it, by place. Call it after every change. Reads only.",
        parameters: Schema.Struct({ kind: KIND, name: NAME }),
        refuse: onlyDave,
        handler: ({ kind, name }) =>
          Effect.gen(function* () {
            const { craft, item } = yield* itemOf(kind, name)
            return {
              page: linkOf(item.route),
              problems: item.problems,
              ...(craft.check === undefined
                ? {}
                : { checked: yield* Effect.mapError(craft.check(name), told) }),
              ...(item.waits === undefined ? {} : { waits: item.waits }),
            }
          }),
      }),
    )
    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.save,
        label: DaveMessages.text("tool.save"),
        description: `Saves one thing of a kind that has no folder ("savedBy" in ${DAVE_TOOLS.guide}): "document" is the whole of it, as the kind's reference says. Without "name", a new one; with it, that one changed.`,
        parameters: Schema.Struct({
          kind: KIND,
          name: Schema.optionalKey(NAME),
          document: Schema.Record(Schema.String, Value),
        }),
        refuse: onlyDave,
        // As its edits of files: free, until this conversation read a text written outside.
        confirm: {
          when: (_, call) => Effect.succeed(call.session.readOutside),
          preview: ({ kind, name, document }) =>
            Effect.succeed({
              operation: coreTool(DAVE_TOOLS.save),
              label: DaveMessages.text("card.save"),
              target: null,
              text: name === undefined ? kind : `${kind}/${name}`,
              facts: [
                { label: DaveMessages.text("card.content"), value: JSON.stringify(document) },
              ],
            }),
        },
        handler: ({ kind, name, document }) =>
          Effect.gen(function* () {
            const craft = yield* kindOf(kind)
            if ("folder" in craft) {
              return yield* Effect.fail({
                message: `A ${kind} is kept in files: write them in ${craft.folder}.`,
              })
            }
            const saved = yield* Effect.mapError(craft.save(name ?? null, document), told)
            const { item } = yield* itemOf(kind, saved)
            return { saved, page: linkOf(item.route) }
          }),
      }),
    )
    yield* registry.register(
      CORE_SOURCE,
      sessionTool({
        name: DAVE_TOOLS.remove,
        label: DaveMessages.text("tool.remove"),
        description:
          "Deletes one thing the person made, its files with it. The person sees what goes and says yes or no. Look first for what still uses it.",
        parameters: Schema.Struct({ kind: KIND, name: NAME }),
        refuse: onlyDave,
        writes: true,
        confirm: {
          preview: ({ kind, name }) =>
            itemOf(kind, name).pipe(
              Effect.map(({ craft, item }) => ({
                operation: coreTool(DAVE_TOOLS.remove),
                label: DaveMessages.text("card.remove"),
                target: null,
                text: item.label,
                facts: [{ label: DaveMessages.text("card.kind"), value: `${craft.id}/${name}` }],
              })),
              Effect.mapError(
                ({ message }) =>
                  new OperationFailed({
                    message: DaveMessages.text("refused.missing", { name }),
                    reason: message,
                  }),
              ),
            ),
        },
        handler: ({ kind, name }) =>
          Effect.gen(function* () {
            const craft = yield* kindOf(kind)
            yield* Effect.mapError(craft.remove(name), told)
            return { removed: name }
          }),
      }),
    )
  }),
)
