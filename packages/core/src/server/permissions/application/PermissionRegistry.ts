import {
  type PermissionGroup,
  type PermissionHolder,
  PermissionsMessages,
  Refused,
} from "@daive/sdk/contracts"
import type { PermissionBook } from "@daive/sdk/server"
import { Cause, Context, Effect, Layer, Option, type Scope, Stream, SubscriptionRef } from "effect"

const BOOK_NAME = /^[a-z][a-z0-9-]{0,39}$/

interface OwnedBook {
  readonly owner: string
  readonly book: PermissionBook
}

/** What a change of mine names (`SetPermissions`). */
export interface PermissionsSet {
  readonly owner: string
  readonly book: string
  readonly holder: string
  readonly digest: string
  readonly values: Readonly<Record<string, string>>
}

const refused = (key: "unknown" | "changed" | "review" | "locked") =>
  Effect.fail(new Refused({ message: PermissionsMessages.text(`refused.${key}`) }))

/**
 * What acts without asking me, book by book (`PermissionBook`), each until its scope closes: the
 * core and the plugins give theirs, Settings › Permissions reads them. A change is checked here,
 * once for all of them, then written by the book that holds the truth. Only the RPC of my page
 * reaches `set`.
 */
export class PermissionRegistry extends Context.Service<
  PermissionRegistry,
  {
    /** Dies on a name that is not one, or taken: its plugin does not load. */
    readonly register: (
      owner: string,
      book: PermissionBook,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** Every book with what it holds, at once and on every change; read only while followed. */
    readonly changes: Stream.Stream<ReadonlyArray<PermissionGroup>>
    readonly set: (change: PermissionsSet) => Effect.Effect<void, Refused>
  }
>()("@daive/core/server/permissions/PermissionRegistry") {
  static readonly layer = Layer.effect(
    PermissionRegistry,
    Effect.gen(function* () {
      const books = yield* SubscriptionRef.make<ReadonlyMap<string, OwnedBook>>(new Map())

      /** A book that breaks shows nothing, and never takes the page with it. */
      const groupsOf = ({ owner, book }: OwnedBook): Stream.Stream<PermissionGroup> =>
        book.holders.pipe(
          Stream.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Stream.failCause(cause)
              : Stream.unwrap(
                  Effect.as(
                    Effect.logWarning(
                      `The permissions of ${owner}.${book.name} do not read.`,
                      cause,
                    ),
                    Stream.succeed<ReadonlyArray<PermissionHolder>>([]),
                  ),
                ),
          ),
          Stream.map((holders) => ({
            owner,
            book: book.name,
            label: book.label,
            help: book.help,
            holders,
          })),
        )

      return PermissionRegistry.of({
        register: Effect.fn("permissions.PermissionRegistry.register")(function* (owner, book) {
          const id = `${owner}.${book.name}`
          yield* Effect.acquireRelease(
            Effect.suspend(() =>
              !BOOK_NAME.test(book.name) || SubscriptionRef.getUnsafe(books).has(id)
                ? Effect.die(
                    new Error(
                      `${owner} registers the permissions "${book.name}": the name is not one (lower case, digits and dashes), or it is registered twice.`,
                    ),
                  )
                : SubscriptionRef.update(books, (all) => new Map([...all, [id, { owner, book }]])),
            ),
            () =>
              SubscriptionRef.update(
                books,
                (all) => new Map([...all].filter(([one]) => one !== id)),
              ),
          )
        }),
        changes: SubscriptionRef.changes(books).pipe(
          Stream.switchMap((all) =>
            all.size === 0
              ? Stream.succeed<ReadonlyArray<PermissionGroup>>([])
              : [...all.values()]
                  .map((one) =>
                    groupsOf(one).pipe(
                      Stream.map((group): ReadonlyArray<PermissionGroup> => [group]),
                    ),
                  )
                  .reduce((before, next) =>
                    Stream.zipLatestWith(before, next, (some, more) => [...some, ...more]),
                  ),
          ),
        ),
        set: Effect.fn("permissions.PermissionRegistry.set")(function* ({
          owner,
          book: name,
          holder: id,
          digest,
          values,
        }) {
          const book = SubscriptionRef.getUnsafe(books).get(`${owner}.${name}`)?.book
          if (book === undefined) return yield* refused("unknown")
          const holders = Option.getOrElse(yield* Stream.runHead(book.holders), () => [])
          const holder = holders.find((one) => one.id === id)
          if (holder === undefined) return yield* refused("unknown")
          if (holder.digest !== digest) return yield* refused("changed")
          if (holder.review !== undefined) return yield* refused("review")
          for (const [key, value] of Object.entries(values)) {
            const permission = holder.permissions.find((one) => one.id === key)
            if (permission === undefined) return yield* refused("unknown")
            if (permission.locked !== undefined) return yield* refused("locked")
            if (!permission.options.some((one) => one.value === value)) {
              return yield* refused("unknown")
            }
          }
          yield* book.set({ holder, values })
        }),
      })
    }),
  )
}
