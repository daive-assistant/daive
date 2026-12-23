import type { CatalogSnapshot, SpaceFollow, TargetRef } from "@daive/sdk/contracts"
import { Effect } from "effect"
import type { Links } from "../../catalog/index.ts"
import { type Members, membersOf, type Published } from "../domain/members.ts"

/** The targets every plugin publishes now, and their links: what the members are found in. */
export const readPublished = (
  links: Links["Service"],
  catalog: CatalogSnapshot,
): Effect.Effect<Published> =>
  Effect.gen(function* () {
    const targets = new Map<string, Effect.Success<ReturnType<typeof links.publishedOfKind>>>()
    const ends = new Map<string, Effect.Success<ReturnType<typeof links.endsOf>>>()
    for (const { kind, plugin } of catalog.targetKinds) {
      if (plugin === "core") continue
      targets.set(kind, yield* links.publishedOfKind(kind))
      ends.set(kind, yield* links.endsOf(kind))
    }
    return {
      targets,
      linksOf: (ref: TargetRef) => ends.get(ref.kind)?.get(ref.id) ?? [],
    }
  })

/** What a space that follows `follows` holds now. */
export const readMembers = (
  links: Links["Service"],
  catalog: CatalogSnapshot,
  follows: ReadonlyArray<SpaceFollow>,
): Effect.Effect<Members> =>
  Effect.map(readPublished(links, catalog), (published) => membersOf(follows, published))
