import { Schema } from "effect"

/**
 * A change of a set of things with an `id`, as a stream sends it: `put` replaces or adds, `gone`
 * takes out. `reset`: forget what you had, `put` is all there is. The first element of a stream is
 * always a reset, so that a stream subscribed again starts right, with no number to follow.
 */
export const KeyedChange = <A extends Schema.Top>(item: A) =>
  Schema.Struct({
    reset: Schema.Boolean,
    put: Schema.Array(item),
    gone: Schema.Array(Schema.String),
  })

/** A keyed change, as `keyedDiff` makes it and `keyedAfter` reads it. */
export interface KeyedChangeOf<A> {
  readonly reset: boolean
  readonly put: ReadonlyArray<A>
  readonly gone: ReadonlyArray<string>
}

/**
 * What changed from `before` to `after`: what is new or no longer `same`, then what left;
 * `null` when nothing did.
 */
export const keyedDiff = <A extends { readonly id: string }>(
  before: ReadonlyMap<string, A>,
  after: ReadonlyMap<string, A>,
  same: (a: A, b: A) => boolean,
): {
  readonly reset: false
  readonly put: ReadonlyArray<A>
  readonly gone: ReadonlyArray<string>
} | null => {
  const put: Array<A> = []
  for (const [id, item] of after) {
    const held = before.get(id)
    if (held === undefined || !same(held, item)) put.push(item)
  }
  const gone: Array<string> = []
  for (const id of before.keys()) if (!after.has(id)) gone.push(id)
  return put.length === 0 && gone.length === 0 ? null : { reset: false, put, gone }
}

/** What `held` becomes with `change`: a reset starts from nothing; the order is that of arrival. */
export const keyedAfter = <A extends { readonly id: string }>(
  held: ReadonlyMap<string, A>,
  change: KeyedChangeOf<A>,
): ReadonlyMap<string, A> => {
  const next = new Map(change.reset ? [] : held)
  for (const id of change.gone) next.delete(id)
  for (const item of change.put) next.set(item.id, item)
  return next
}
