import type { Craft } from "@daive/sdk/server"
import { Context, Effect, Layer, type Scope } from "effect"

/** A craft as Dave names it: `<owner>.<name>` (`agents.agent`). */
export type OwnedCraft = Craft & { readonly id: string }

const CRAFT_NAME = /^[a-z][a-z0-9-]{0,39}$/

/**
 * What I make with the core and with each plugin (`Craft`), each until its scope closes: the givers
 * write it, Dave reads it, so that neither knows the other.
 */
export class CraftRegistry extends Context.Service<
  CraftRegistry,
  {
    /** Dies on a name that is not one, or taken: its plugin does not load. */
    readonly register: (owner: string, craft: Craft) => Effect.Effect<void, never, Scope.Scope>
    /** Those there are now, by id. */
    readonly list: Effect.Effect<ReadonlyArray<OwnedCraft>>
  }
>()("@daive/core/server/dave/CraftRegistry") {
  static readonly layer = Layer.effect(
    CraftRegistry,
    Effect.sync(() => {
      const crafts = new Map<string, OwnedCraft>()
      return CraftRegistry.of({
        register: Effect.fn("dave.CraftRegistry.register")(function* (owner, craft) {
          const id = `${owner}.${craft.name}`
          yield* Effect.acquireRelease(
            Effect.suspend(() => {
              if (!CRAFT_NAME.test(craft.name) || crafts.has(id)) {
                return Effect.die(
                  new Error(
                    `${owner} registers the craft "${craft.name}": its name is not one (lower case, digits and dashes), or it is registered twice.`,
                  ),
                )
              }
              crafts.set(id, { ...craft, id })
              return Effect.void
            }),
            () => Effect.sync(() => crafts.delete(id)),
          )
        }),
        list: Effect.sync(() => [...crafts.values()].toSorted((a, b) => a.id.localeCompare(b.id))),
      })
    }),
  )
}
