import { Effect, Schema, Semaphore, type Stream, SubscriptionRef } from "effect"
import {
  type FilterGrammar,
  type FilterGroup,
  type FilterInfo,
  type FilterSubject,
  filterMatches,
  literal,
  type NamedFilter,
  parseFilter,
  printFilter,
  Refused,
  type Text,
} from "../contracts/index.ts"
import { type FileTooNew, PluginFiles } from "./Files.ts"

/**
 * Views or filters the person makes on something a plugin lists, each a name and conditions in
 * the plugin's language (`FilterGrammar`): kept in one file of the plugin's own (`PluginFiles`),
 * checked when saved, and read synchronously by whatever says which views and filters a thing is
 * in. A plugin keeps one list for its views and another for its filters.
 */

/** The longest name one may have. */
export const MAX_FILTER_NAME = 60

/** One made, with its conditions read once. */
export interface ReadNamed<A extends NamedFilter = NamedFilter> {
  readonly made: A
  readonly filter: FilterGroup
}

export interface NamedFilters<A extends NamedFilter = NamedFilter> {
  /** In their order, now and on every change. */
  readonly changes: Stream.Stream<ReadonlyArray<ReadNamed<A>>>
  /** Now. */
  readonly current: () => ReadonlyArray<ReadNamed<A>>
  /**
   * Makes one (`id` null) or changes one: refused when the name is empty, the conditions do not
   * read (why, as the editor says it), it is gone, or there are too many.
   */
  readonly save: (input: {
    readonly id: string | null
    readonly name: string
    readonly filter: string
  }) => Effect.Effect<A, Refused>
  /** Removes one; its id is never given again. */
  readonly remove: (id: string) => Effect.Effect<void, Refused>
  /** The ids of those a thing passes, given what it reads and the person's username for `me`. */
  readonly idsOf: (subject: FilterSubject, me: string | null) => ReadonlyArray<string>
}

export interface NamedFiltersOptions<A extends NamedFilter> {
  readonly grammar: FilterGrammar
  /** Its file among the plugin's own: `views.json`. */
  readonly file: string
  /** One of them, as the file keeps it. */
  readonly item: Schema.Codec<A, unknown>
  /** The letter of its ids: `v1`, `f1`. */
  readonly prefix: string
  /** Ids it never gives (the fixed views'). */
  readonly reserved?: ReadonlyArray<string> | undefined
  readonly max: number
  /** Why a save or a removal is refused, in the plugin's words. */
  readonly refused: {
    readonly name: Text
    readonly missing: Text
    readonly tooMany: Text
  }
}

/** A made filter as a list offers it (`FilterInfo`): its name as the person wrote it. */
export const filterInfoOf = (made: NamedFilter): FilterInfo => ({
  id: made.id,
  label: literal(made.name),
})

/**
 * The number of the next id: from `from` (what the file counted), past those taken and reserved.
 * An id is never given twice, so that what names one removed never comes to name another.
 */
const nextNumber = (
  prefix: string,
  from: number,
  reserved: ReadonlyArray<string>,
  taken: ReadonlyArray<string>,
): number => {
  const used = new Set([...reserved, ...taken])
  let n = Math.max(1, from)
  while (used.has(`${prefix}${n}`)) n++
  return n
}

/**
 * The views or filters a plugin keeps, in the file `{ version: 1, next, items }`: `next` is the
 * number of the next id. A file that cannot be read is set aside and read as none (`PluginFiles`);
 * one a newer version wrote fails, and is never written over. One whose conditions no longer read
 * in the grammar is not read, and leaves the file at the next save.
 */
export const makeNamedFilters = <A extends NamedFilter>(
  options: NamedFiltersOptions<A>,
): Effect.Effect<NamedFilters<A>, FileTooNew, PluginFiles> =>
  Effect.gen(function* () {
    const { grammar, refused: words } = options
    const files = yield* PluginFiles
    const file = yield* files.file(options.file, {
      schema: Schema.Struct({
        version: Schema.Literal(1),
        next: Schema.Number,
        items: Schema.Array(options.item),
      }),
      version: 1,
      empty: { version: 1 as const, next: 1, items: [] as ReadonlyArray<A> },
    })
    const readOf = (made: A): ReadNamed<A> | null => {
      const parsed = parseFilter(grammar, made.filter)
      return parsed._tag === "Ok" ? { made, filter: parsed.filter } : null
    }
    const held = yield* SubscriptionRef.make<ReadonlyArray<ReadNamed<A>>>(
      (yield* file.read).items.flatMap((made) => {
        const read = readOf(made)
        return read === null ? [] : [read]
      }),
    )
    // Read synchronously by whoever says which views a thing is in: the last value of `held`.
    let now = yield* SubscriptionRef.get(held)

    const refused = (message: Text) => new Refused({ message })
    // One save or removal at a time: two at once would read the same list and the same number.
    const lock = yield* Semaphore.make(1)

    /** Keeps `all`, and `next` as the count when an id was given. */
    const write = (all: ReadonlyArray<ReadNamed<A>>, next?: number) =>
      file
        .update((content) => ({
          version: 1 as const,
          next: next ?? content.next,
          items: all.map((one) => one.made),
        }))
        .pipe(
          // `now` first: what the change wakes reads the views and filters with it.
          Effect.andThen(
            Effect.sync(() => {
              now = all
            }),
          ),
          Effect.andThen(SubscriptionRef.set(held, all)),
        )

    const save: NamedFilters<A>["save"] = (input) =>
      Effect.gen(function* () {
        const name = input.name.trim()
        if (name === "") return yield* refused(words.name)
        const parsed = parseFilter(grammar, input.filter)
        // Why the text is not a filter, as the editor says it.
        if (parsed._tag === "Error") return yield* refused(parsed.error.message)
        const before = yield* SubscriptionRef.get(held)
        if (input.id !== null && !before.some((one) => one.made.id === input.id)) {
          return yield* refused(words.missing)
        }
        if (input.id === null && before.length >= options.max) {
          return yield* refused(words.tooMany)
        }
        const number =
          input.id === null
            ? nextNumber(
                options.prefix,
                (yield* file.read).next,
                options.reserved ?? [],
                before.map((one) => one.made.id),
              )
            : null
        const made = {
          id: number === null ? input.id : `${options.prefix}${number}`,
          name: name.slice(0, MAX_FILTER_NAME),
          filter: printFilter(grammar, parsed.filter),
        } as A
        const read: ReadNamed<A> = { made, filter: parsed.filter }
        if (number === null) {
          yield* write(before.map((one) => (one.made.id === made.id ? read : one)))
        } else {
          yield* write([...before, read], number + 1)
        }
        return made
      }).pipe(lock.withPermits(1))

    const remove: NamedFilters<A>["remove"] = (id) =>
      Effect.gen(function* () {
        const before = yield* SubscriptionRef.get(held)
        if (!before.some((one) => one.made.id === id)) return yield* refused(words.missing)
        yield* write(before.filter((one) => one.made.id !== id))
      }).pipe(lock.withPermits(1))

    return {
      changes: SubscriptionRef.changes(held),
      current: () => now,
      save,
      remove,
      idsOf: (subject, me) =>
        now
          .filter((one) => filterMatches(grammar, one.filter, subject, me))
          .map((one) => one.made.id),
    } satisfies NamedFilters<A>
  })
