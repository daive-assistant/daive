import { Clock, Context, Effect, FileSystem, Layer } from "effect"
import { Home, type JsonFile } from "../../platform/index.ts"
import {
  REVIEW_FILE_SPEC,
  REVIEW_KEPT_MS,
  REVIEWS_FOLDER,
  type ReviewFile,
  reviewFileName,
} from "../domain/reviewFile.ts"

/**
 * The review of each session, one file each (`reviews/<session>.json`, mode `0600`), opened through
 * `Home.file`: every write goes through its `update`, serialized. A session id names a file only
 * once the sessions held it: the caller checks it first (`HeldSessions.get`).
 */
export class ReviewStore extends Context.Service<
  ReviewStore,
  {
    /** The file of the session `session`, which the caller found held. */
    readonly fileOf: (session: string) => Effect.Effect<JsonFile<ReviewFile>>
    /** Whether the session `session` has a file on disk (without opening one). */
    readonly has: (session: string) => Effect.Effect<boolean>
    /**
     * Deletes the files untouched for 30 days of the sessions no longer held (`held` says which
     * are): a session closed then resumed within that time finds its notes.
     */
    readonly sweep: (held: ReadonlySet<string>) => Effect.Effect<void>
  }
>()("@daive/core/server/reviews/ReviewStore") {
  static readonly layer = Layer.effect(
    ReviewStore,
    Effect.gen(function* () {
      const home = yield* Home
      const fs = yield* FileSystem.FileSystem
      // `Home.file` makes no folder: the reviews' is made first.
      const folder = yield* home.folder(REVIEWS_FOLDER)

      return ReviewStore.of({
        fileOf: Effect.fn("reviews.ReviewStore.fileOf")(function* (session: string) {
          return yield* Effect.orDie(home.file(reviewFileName(session), REVIEW_FILE_SPEC))
        }),
        has: Effect.fn("reviews.ReviewStore.has")(function* (session: string) {
          return yield* fs
            .exists(`${folder}/${session}.json`)
            .pipe(Effect.orElseSucceed(() => false))
        }),
        sweep: Effect.fn("reviews.ReviewStore.sweep")(function* (held: ReadonlySet<string>) {
          const now = yield* Clock.currentTimeMillis
          const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed(() => []))
          for (const name of names) {
            if (!name.endsWith(".json")) continue
            const session = name.slice(0, -".json".length)
            if (held.has(session)) continue
            const info = yield* Effect.option(fs.stat(`${folder}/${name}`))
            if (info._tag === "None") continue
            const changed =
              info.value.mtime._tag === "Some" ? info.value.mtime.value.getTime() : now
            if (now - changed > REVIEW_KEPT_MS) yield* home.remove(reviewFileName(session))
          }
        }),
      })
    }),
  )
}
