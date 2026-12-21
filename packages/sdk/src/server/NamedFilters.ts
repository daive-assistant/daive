import { Effect, Schema, Semaphore, Stream, SubscriptionRef } from "effect"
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
import {
  type AuthoredFile,
  type AuthoredFilesEnv,
  type AuthoredFolder,
  makeAuthoredFiles,
} from "./AuthoredFiles.ts"
import { type FileTooNew, PluginFiles } from "./Files.ts"

/**
 * Views or filters the person makes on something a plugin lists, each a name and conditions in
 * the plugin's language (`FilterGrammar`): kept in one file of the plugin's own (`PluginFiles`),
 * checked when saved, and read synchronously by whatever says which views and filters a thing is
 * in. A plugin keeps one list for its views and another for its filters.
 *
 * Two ways to keep them. In one file of the plugin's own (`PluginFiles`, `{ version, next, items }`:
 * its ids count up, `v1`, `v2`), or, `authored: true`, one file each in a folder the project keeps
 * in git (`AuthoredFiles`, `<folder>/<id>.json`, `{ version: 1, name, filter }`): a teammate adds
 * one without a conflict, and its id comes from its name (`This cycle` is `thisCycle`).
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
  /**
   * The files that cannot be read as one (not JSON, another version, conditions that do not read,
   * a name that is no id), now and on every change: named, left as they are, the others working.
   * Always none for the one-file mode, which sets a file aside instead.
   */
  readonly unreadable: Stream.Stream<ReadonlyArray<UnreadableNamed>>
  /** Now. */
  readonly currentUnreadable: () => ReadonlyArray<UnreadableNamed>
}

/** A file of a folder of views or filters that cannot be read, and why. */
export interface UnreadableNamed {
  readonly id: string
  readonly file: string
  readonly reason: Text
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

export interface AuthoredNamedFiltersOptions {
  readonly grammar: FilterGrammar
  /** Its folder among the plugin's authored ones: `views`. */
  readonly folder: string
  /** One file each in that folder, in git with the project: no counter, ids from names. */
  readonly authored: true
  /** Ids it never gives (the fixed views'): `mine`. */
  readonly reserved?: ReadonlyArray<string> | undefined
  /** The word an id starts with when a name gives none or starts with a digit: `item`. */
  readonly fallback?: string | undefined
  readonly max: number
  readonly refused: NamedFiltersOptions<NamedFilter>["refused"]
}

/** What an id of a view or a filter is (`ViewInfo.id`, `FilterInfo.id`). */
export const NAMED_ID = /^[a-z][A-Za-z0-9]{0,39}$/

const MAX_ID = 40

/** A name in camelCase, ASCII only: `This cycle` is `thisCycle`, `Prêt à relire` is `pretARelire`. */
export const camelCaseOf = (name: string): string =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word !== "")
    .map((word, i) =>
      i === 0
        ? word.toLowerCase()
        : `${word.slice(0, 1).toUpperCase()}${word.slice(1).toLowerCase()}`,
    )
    .join("")

/**
 * The id a new one named `name` is given: its name in camelCase fitted to `NAMED_ID` (a name that
 * gives none, or starts with a digit, starts with `fallback`), then `2`, `3`... while it is taken
 * (a file of the folder, whatever it holds) or reserved. Letter case does not tell two apart: a
 * file system may not either.
 */
export const idFromName = (
  name: string,
  taken: ReadonlyArray<string>,
  reserved: ReadonlyArray<string> = [],
  fallback = "item",
): string => {
  const camel = camelCaseOf(name)
  const word = /^[a-z]/.test(camel)
    ? camel
    : `${fallback}${camel.slice(0, 1).toUpperCase()}${camel.slice(1)}`
  const used = new Set([...taken, ...reserved].map((one) => one.toLowerCase()))
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? "" : String(n)
    const candidate = `${word.slice(0, MAX_ID - suffix.length)}${suffix}`
    if (!used.has(candidate.toLowerCase())) return candidate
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
const makeInFile = <A extends NamedFilter>(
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
      unreadable: Stream.succeed<ReadonlyArray<UnreadableNamed>>([]),
      currentUnreadable: () => [],
    } satisfies NamedFilters<A>
  })

/** What a view's or a filter's file holds; its id is the file's name. */
const AuthoredNamed = Schema.Struct({
  version: Schema.Literal(1),
  name: Schema.String,
  filter: Schema.String,
})
type AuthoredNamed = typeof AuthoredNamed.Type

/** What a folder holds, read in the grammar: the files that read, and those that do not. */
interface Derived {
  readonly read: ReadonlyArray<ReadNamed>
  readonly unreadable: ReadonlyArray<UnreadableNamed>
}

const deriveOf = (grammar: FilterGrammar, folder: AuthoredFolder<AuthoredNamed>): Derived => {
  const read: Array<ReadNamed> = []
  const unreadable: Array<UnreadableNamed> = folder.unreadable.map((one) => ({
    id: one.id,
    file: one.file,
    reason: literal(one.reason),
  }))
  const unread = (file: AuthoredFile<AuthoredNamed>, reason: Text) =>
    unreadable.push({ id: file.id, file: file.file, reason })
  for (const file of folder.files) {
    if (!NAMED_ID.test(file.id)) {
      unread(
        file,
        literal(`${file.id} is not an id: letters and digits, starting with a lowercase letter`),
      )
    } else if (file.value.name.trim() === "") {
      unread(file, literal("it has no name"))
    } else {
      const parsed = parseFilter(grammar, file.value.filter)
      if (parsed._tag === "Error") unread(file, parsed.error.message)
      else {
        read.push({
          made: { id: file.id, name: file.value.name, filter: file.value.filter },
          filter: parsed.filter,
        })
      }
    }
  }
  return {
    read: read.toSorted((a, b) => (a.made.id < b.made.id ? -1 : a.made.id > b.made.id ? 1 : 0)),
    unreadable: unreadable.toSorted((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0)),
  }
}

const sameRead = (a: Derived, b: Derived): boolean =>
  JSON.stringify(a.read.map((one) => one.made)) === JSON.stringify(b.read.map((one) => one.made))
const sameUnreadable = (a: Derived, b: Derived): boolean =>
  JSON.stringify(a.unreadable) === JSON.stringify(b.unreadable)

const makeInFolder = (
  options: AuthoredNamedFiltersOptions,
): Effect.Effect<NamedFilters, never, AuthoredFilesEnv> =>
  Effect.gen(function* () {
    const { grammar, refused: words } = options
    const reserved = options.reserved ?? []
    const files = yield* makeAuthoredFiles({
      folder: options.folder,
      schema: AuthoredNamed,
      version: 1,
      // Any name that is a file name: one that is no id is named as unreadable, not hidden.
      id: /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/,
    })

    // The folder, read in the grammar once for each state of it.
    let last: { readonly folder: AuthoredFolder<AuthoredNamed>; readonly derived: Derived } | null =
      null
    const derive = (folder: AuthoredFolder<AuthoredNamed>): Derived => {
      if (last?.folder === folder) return last.derived
      const derived = deriveOf(grammar, folder)
      last = { folder, derived }
      return derived
    }

    const refused = (message: Text) => new Refused({ message })
    // One save or removal at a time: two at once would read the same folder and give the same id.
    const lock = yield* Semaphore.make(1)

    const save: NamedFilters["save"] = (input) =>
      Effect.gen(function* () {
        const name = input.name.trim()
        if (name === "") return yield* refused(words.name)
        const parsed = parseFilter(grammar, input.filter)
        if (parsed._tag === "Error") return yield* refused(parsed.error.message)
        // Read the folder again: a file added by hand a moment ago is not yet told by its watcher.
        const folder = yield* files.current
        const derived = derive(folder)
        if (input.id !== null && !derived.read.some((one) => one.made.id === input.id)) {
          return yield* refused(words.missing)
        }
        if (input.id === null && derived.read.length >= options.max) {
          return yield* refused(words.tooMany)
        }
        const id =
          input.id ??
          idFromName(
            name,
            [...folder.files, ...folder.unreadable].map((one) => one.id),
            reserved,
            options.fallback,
          )
        const made: NamedFilter = {
          id,
          name: name.slice(0, MAX_FILTER_NAME),
          filter: printFilter(grammar, parsed.filter),
        }
        yield* files
          .write(id, { version: 1, name: made.name, filter: made.filter })
          .pipe(Effect.mapError((error) => refused(literal(error.detail))))
        return made
      }).pipe(lock.withPermits(1))

    const remove: NamedFilters["remove"] = (id) =>
      Effect.gen(function* () {
        const derived = derive(yield* files.current)
        if (!derived.read.some((one) => one.made.id === id)) return yield* refused(words.missing)
        yield* files.remove(id).pipe(Effect.mapError((error) => refused(literal(error.detail))))
      }).pipe(lock.withPermits(1))

    const derivedChanges = files.changes.pipe(Stream.map(derive))
    return {
      changes: derivedChanges.pipe(
        Stream.changesWith(sameRead),
        Stream.map((derived) => derived.read),
      ),
      current: () => derive(files.peek()).read,
      save,
      remove,
      idsOf: (subject, me) =>
        derive(files.peek())
          .read.filter((one) => filterMatches(grammar, one.filter, subject, me))
          .map((one) => one.made.id),
      unreadable: derivedChanges.pipe(
        Stream.changesWith(sameUnreadable),
        Stream.map((derived) => derived.unreadable),
      ),
      currentUnreadable: () => derive(files.peek()).unreadable,
    } satisfies NamedFilters
  })

/**
 * The views or filters a plugin keeps. `file`: in one file of the plugin's own, `{ version: 1,
 * next, items }`, where `next` is the number of the next id; a file that cannot be read is set
 * aside and read as none (`PluginFiles`), one a newer version wrote fails and is never written
 * over, and one whose conditions no longer read in the grammar is not read and leaves the file at
 * the next save. `authored: true`: one file each in a folder of the project (`AuthoredFiles`):
 * `<id>.json` is `{ version: 1, name, filter }`, the id comes from the name, one that cannot be
 * read in any way is named by `unreadable` and never rewritten nor removed.
 */
export function makeNamedFilters<A extends NamedFilter>(
  options: NamedFiltersOptions<A>,
): Effect.Effect<NamedFilters<A>, FileTooNew, PluginFiles>
export function makeNamedFilters(
  options: AuthoredNamedFiltersOptions,
): Effect.Effect<NamedFilters, never, AuthoredFilesEnv>
export function makeNamedFilters(
  options: NamedFiltersOptions<NamedFilter> | AuthoredNamedFiltersOptions,
):
  | Effect.Effect<NamedFilters, FileTooNew, PluginFiles>
  | Effect.Effect<NamedFilters, never, AuthoredFilesEnv> {
  return "authored" in options ? makeInFolder(options) : makeInFile(options)
}
