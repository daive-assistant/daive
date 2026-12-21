import { literal } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Catalog, defineServerPlugin, targetKind } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"

/** The address of the thing 7 of `link-parser`, which this plugin cannot read. */
const THING_ADDRESS = "https://things.test/thing/7"

interface Note {
  readonly id: string
}

/** One note, linked by address to a thing it does not know: the link waits for who parses it. */
export default defineServerPlugin(definePlugin("link-declarer", {}), {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const catalog = yield* Catalog
      yield* catalog.registerTargetKind(
        targetKind<Note>({
          kind: "note",
          label: literal("Note"),
          plural: literal("Notes"),
          trust: "own",
          fields: {},
          identify: (note) => ({
            id: note.id,
            label: `note ${note.id}`,
            title: `Note ${note.id}`,
            url: null,
            href: null,
            name: note.id,
          }),
          values: () => ({}),
          resolve: (id) => Effect.succeed({ id }),
          workspaceFor: () => ({ _tag: "Nowhere", reason: literal("nowhere") }),
          links: () => [
            {
              relation: "link-declarer.about",
              to: { reference: THING_ADDRESS },
              certainty: "certain",
            },
          ],
        }),
      )
      yield* catalog.publish("note", Stream.make([{ id: "n1" }]))
    }),
  ),
})
