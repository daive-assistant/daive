import { Schema } from "effect"

/**
 * `next`, where an item equal to the one of the same key before is that very object; `before`
 * itself when nothing changed. A list kept this way lets every reader of one of its items, and
 * `memo` on it, see that the item did not change. Pure.
 */
export const keepSame =
  <T>(keyOf: (item: T) => string, equal: (a: T, b: T) => boolean) =>
  (before: ReadonlyArray<T>, next: ReadonlyArray<T>): ReadonlyArray<T> => {
    if (before === next) return before
    const known = new Map<string, T>()
    for (const item of before) known.set(keyOf(item), item)
    let same = before.length === next.length
    const kept = next.map((item, index) => {
      const old = known.get(keyOf(item))
      const chosen = old !== undefined && (old === item || equal(old, item)) ? old : item
      if (chosen !== before[index]) same = false
      return chosen
    })
    return same ? before : kept
  }

/**
 * `keepSame` by `id`, equal by every field of `item` (`Schema.toEquivalence`): what `watchAtom`'s
 * `keep` takes for a list of records, `before` being `null` at the first value.
 */
export const keepById = <A extends { readonly id: string }>(item: Schema.Schema<A>) => {
  const kept = keepSame<A>((one) => one.id, Schema.toEquivalence(item))
  return (before: ReadonlyArray<A> | null, next: ReadonlyArray<A>): ReadonlyArray<A> =>
    before === null ? next : kept(before, next)
}
