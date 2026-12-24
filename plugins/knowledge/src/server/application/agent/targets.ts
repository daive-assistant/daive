import {
  type FieldType,
  lowered,
  lowestTrust,
  type TargetKindInfo,
  type TargetRef,
  type TargetSnapshot,
  type Trust,
  targetKey,
  textOf,
} from "@daive/sdk/contracts"
import { Catalog } from "@daive/sdk/server"
import { Effect } from "effect"
import { catalogNow } from "./keepers.ts"

/** The things of my tools, as Claude reads them: what their plugins publish, and nothing more. */

/** How a target is told in a list: by its reference, then its title. */
export const titleOf = ({ label, title }: Pick<TargetSnapshot, "label" | "title">): string =>
  title === "" || title === label ? label : `${label} · ${title}`

/** Who wrote the words of `snapshot`, a target of the kind `info`. */
export const trustOf = (info: TargetKindInfo | undefined, snapshot: TargetSnapshot): Trust =>
  lowered(info?.fields.find(({ name }) => name === "title")?.trust ?? "team", snapshot.outside)

/** A field that holds what somebody wrote, which a snapshot leaves out. */
const isWritten = (type: FieldType): boolean =>
  type === "text" ||
  type === "markdown" ||
  (typeof type === "object" && "list" in type && (type.list === "text" || type.list === "markdown"))

export interface ReadTarget {
  readonly text: string
  readonly trust: Trust
}

/**
 * What the target `ref` says of itself now: its fields, its written ones whole, what it is linked
 * to. The titles of those are words too: anybody may have written one that names it.
 */
export const readTarget = (
  ref: TargetRef,
): Effect.Effect<ReadTarget, { readonly message: string }, Catalog> =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const infos = (yield* catalogNow)?.targetKinds
    const infoOf = (name: string) => infos?.find(({ kind }) => kind === name)
    const info = infoOf(ref.kind)
    const target = yield* catalog.resolve(ref).pipe(
      Effect.mapError((error) => ({
        message:
          error._tag === "TargetMissing"
            ? `${targetKey(ref)} is gone from its tool: take it out with knowledge_done.`
            : `${targetKey(ref)} cannot be read now: its tool does not answer. Leave it for another time.`,
      })),
    )
    const facts = (info?.fields ?? [])
      .filter(({ builtin, lazy }) => builtin !== true && !lazy)
      .flatMap(({ name, type }) => {
        const value = target.values[name]
        const words = value === undefined ? "" : textOf(value, type).trim()
        return words === "" ? [] : [`${name}: ${words}`]
      })
    const written = yield* Effect.forEach(
      (info?.fields ?? []).filter(({ lazy, type }) => lazy && isWritten(type)),
      ({ name, type }) =>
        catalog.readField(ref, name).pipe(
          Effect.map((value) => textOf(value, type).trim()),
          Effect.orElseSucceed(() => ""),
          Effect.map((words) => (words === "" ? [] : [`${name}:\n${words}`])),
        ),
    )
    const links = yield* catalog.links(ref)
    const linked = yield* Effect.forEach(links, ({ from, to, relation }) => {
      const [other, says] =
        targetKey(from) === targetKey(ref) ? [to, relation] : [from, `${relation} (from there)`]
      return Effect.map(catalog.targets(other.kind), (all) => {
        const known = all.find((one) => one.ref.id === other.id)
        return known === undefined
          ? []
          : [
              {
                line: `- ${says}: ${other.kind} ${titleOf(known)}`,
                trust: trustOf(infoOf(other.kind), known),
              },
            ]
      })
    })
    const ties = linked.flat()
    return {
      text: [
        [`reference: ${target.label}`, `title: ${target.title}`, `address: ${target.url ?? "none"}`]
          .concat(target.who === undefined ? [] : [`who: ${target.who}`])
          .concat(target.stages.length === 0 ? [] : [`stages: ${target.stages.join(", ")}`])
          .concat(facts)
          .join("\n"),
        ...written.flat(),
        ...(ties.length === 0 ? [] : [`linked to:\n${ties.map(({ line }) => line).join("\n")}`]),
      ].join("\n\n"),
      trust: lowestTrust([trustOf(info, target), ...ties.map(({ trust }) => trust)]),
    }
  })
