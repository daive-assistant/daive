import { canonicalJson, lowestTrust, type Value } from "@daive/sdk/contracts"
import type { KeptBatch, RelationChange, ThingChange } from "./batch.ts"
import { COPIED } from "./copy.ts"
import { linkSeen, seenOf } from "./plan.ts"
import { type Held, isOfTool, keyOf, trustOf } from "./record.ts"
import { type Edge, isWritable, type NodeSet, type Props, type WriteParams } from "./statements.ts"
import { wordsOf } from "./words.ts"

/**
 * Undoing a write: each thing and each relation goes back to what it was before it, unless it is no
 * longer as the write left it. It is told by what they hold, so that a change made in Neo4j itself
 * counts as one made here.
 */

export interface UndoPlan {
  /** `null`: there is nothing to change. */
  readonly params: WriteParams | null
  readonly restored: number
  /** The titles of what is left as it is. */
  readonly kept: ReadonlyArray<string>
  /** What is left as it is: to undo later, once what came after is undone too. */
  readonly left: Changed
}

type Changed = Pick<KeptBatch, "things" | "relations">

/** What changes without anybody changing the thing. */
const MOVING: ReadonlySet<string> = new Set([
  "daive_key",
  "daive_at",
  "daive_words",
  "daive_embedded",
  "daive_embedding",
])

const same = (a: Value | undefined, b: Value | undefined): boolean =>
  canonicalJson(a ?? null) === canonicalJson(b ?? null)

const WHOLE = { whole: false, aside: [] }

/** Whether `now` is what a write left (`after`); `whole`: with nothing more, as it created it. */
const isAsLeft = (
  now: Props,
  after: Props,
  { whole, aside }: { readonly whole: boolean; readonly aside: ReadonlyArray<string> },
): boolean =>
  [...new Set([...Object.keys(after), ...(whole ? Object.keys(now) : [])])].every(
    (name) => MOVING.has(name) || aside.includes(name) || same(now[name], after[name]),
  )

/** `now`: the things and the relations the write touched, as they are, and every relation of those things. */
export const planUndo = (
  base: string,
  { things, relations }: Changed,
  now: { readonly things: ReadonlyMap<string, Held>; readonly edges: ReadonlyArray<Edge> },
): UndoPlan => {
  const left = { things: [] as ThingChange[], relations: [] as RelationChange[] }
  let restored = 0

  // ——— The things ———
  const asLeft = (one: ThingChange): boolean => {
    const held = now.things.get(one.id)
    if (one.after === null) return held === undefined
    return (
      held !== undefined &&
      held.type === one.after.type &&
      isAsLeft(held.props, one.after.props, {
        whole: one.before === null,
        aside: isOfTool(held) ? COPIED : [],
      })
    )
  }
  // A relation goes back only between two things that will be there, a thing only once nothing
  // more stands on it: what is created again is known first.
  const back = things.filter(
    (one) => one.after === null && isWritable(one.before?.type ?? "") && asLeft(one),
  )
  const there = (id: string) => now.things.has(id) || back.some((one) => one.id === id)

  // ——— The relations ———
  const cut = new Set<string>()
  const links: Array<WriteParams["relations"][number]> = []
  const seen: Array<WriteParams["links"][number]> = []
  const ends = new Set<string>()
  /** `gone`: there is nothing left to undo of it, as when the answer of an undo never came. */
  const restore = (one: RelationChange): "restored" | "kept" | "gone" => {
    const held = now.edges.find((edge) => edge.id === one.id)
    if (held !== undefined && one.before !== null && isAsLeft(held.props, one.before, WHOLE)) {
      return "gone"
    }
    if (one.after !== null) {
      if (held === undefined) return one.before === null ? "gone" : "kept"
      if (!isAsLeft(held.props, one.after, { whole: one.before === null, aside: [] })) return "kept"
      if (one.before === null) {
        cut.add(one.id)
        seen.push(linkSeen(base, held, held.at))
        ends.add(one.from).add(one.to)
        return "restored"
      }
    } else if (
      now.edges.some(
        (edge) =>
          !cut.has(edge.id) &&
          (edge.id === one.id ||
            (edge.name === one.name && edge.from === one.from && edge.to === one.to)),
      )
    ) {
      return "kept"
    }
    if (one.before === null || !there(one.from) || !there(one.to) || !isWritable(one.name)) {
      return "kept"
    }
    seen.push(linkSeen(base, one, held?.at ?? -1))
    links.push({
      id: one.id,
      name: one.name,
      from: keyOf(base, one.from),
      to: keyOf(base, one.to),
      set: one.before,
    })
    ends.add(one.from).add(one.to)
    return "restored"
  }
  // What it wrote first: what it removed may come back in its place.
  for (const one of relations.toSorted(
    (a, b) => Number(a.after === null) - Number(b.after === null),
  )) {
    const outcome = restore(one)
    if (outcome === "restored") restored++
    if (outcome === "kept") left.relations.push(one)
  }

  const nodes: Array<NodeSet> = []
  const gone: Array<string> = []
  for (const one of things) {
    const held = now.things.get(one.id)
    const { before, after } = one
    if (before === null) {
      // Already gone: there is nothing left to undo of it.
      if (held === undefined) continue
      const stands = now.edges.some(
        (edge) => (edge.from === one.id || edge.to === one.id) && !cut.has(edge.id),
      )
      if (stands || !asLeft(one)) {
        left.things.push(one)
        continue
      }
      gone.push(one.id)
    } else {
      if (held?.type === before.type && isAsLeft(held.props, before.props, WHOLE)) continue
      if (!asLeft(one) || !isWritable(before.type)) {
        left.things.push(one)
        continue
      }
      const set =
        held !== undefined && isOfTool(held) ? withoutCopied(before.props, held) : before.props
      const props = { ...held?.props, ...set }
      nodes.push({
        key: keyOf(base, one.id),
        was: after?.type ?? null,
        type: before.type,
        set: {
          ...set,
          daive_words: wordsOf(props),
          daive_embedded: null,
          daive_embedding: null,
        },
      })
    }
    restored++
    ends.add(one.id)
  }
  const kept = [...left.relations, ...left.things].map(({ title }) => title)
  if (restored === 0) return { params: null, restored, kept, left }

  return {
    params: {
      base,
      seen: seenOf(base, ends, now.things),
      links: seen,
      cut: [...cut],
      gone: gone.map((id) => keyOf(base, id)),
      things: nodes,
      relations: links,
    },
    restored,
    kept,
    left,
  }
}

/** What its tool says of a thing stays as it is now, and what came from outside stays so. */
const withoutCopied = (before: Props, held: Held): Props => ({
  ...Object.fromEntries(Object.entries(before).filter(([name]) => !COPIED.includes(name))),
  daive_trust: lowestTrust([trustOf(before), trustOf(held.props)]),
})
