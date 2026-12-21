import type { KnownChecks } from "@daive/sdk/contracts"
import { Context, Effect, FileSystem, Layer, Option, Path } from "effect"
import { Preferences } from "../../settings/index.ts"
import {
  type CheckScripts,
  checkScriptsOf,
  PACKAGE_FILE_AT_MOST,
  scriptsOf,
} from "../domain/packageChecks.ts"

/** What a folder's `package.json` gave, kept while the file stays as it was. */
interface Kept {
  readonly mtime: number | null
  readonly size: number
  readonly scripts: CheckScripts
}

/**
 * What a folder calls its checks, beyond the vocabulary of the receipt (`CheckKind`): the scripts
 * of its `package.json`, and my own list (`Preferences.sessions.checks`). Read again as soon as the
 * file's time or size changes; one that cannot be read, or is over 64 KiB, gives no script.
 * `of` never fails. Internal to the context: `ListReceiptChecks` and the sessions' books use it.
 */
export class ReceiptChecks extends Context.Service<
  ReceiptChecks,
  {
    readonly of: (cwd: string) => Effect.Effect<KnownChecks>
  }
>()("@daive/core/server/sessions/ReceiptChecks") {
  static readonly layer = Layer.effect(
    ReceiptChecks,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const preferences = yield* Preferences
      const kept = new Map<string, Kept>()

      const scriptsIn = (cwd: string) =>
        Effect.gen(function* () {
          const file = path.join(cwd, "package.json")
          const info = yield* fs.stat(file)
          const mtime = Option.match(info.mtime, {
            onNone: () => null,
            onSome: (date) => date.getTime(),
          })
          const size = Number(info.size)
          const before = kept.get(file)
          if (before !== undefined && before.mtime === mtime && before.size === size) {
            return before.scripts
          }
          const scripts =
            info.type === "File" && size <= PACKAGE_FILE_AT_MOST
              ? checkScriptsOf(scriptsOf(yield* fs.readFileString(file)))
              : {}
          kept.set(file, { mtime, size, scripts })
          return scripts
        }).pipe(
          Effect.catch(() =>
            Effect.sync((): CheckScripts => {
              kept.delete(path.join(cwd, "package.json"))
              return {}
            }),
          ),
        )

      return ReceiptChecks.of({
        of: Effect.fn("sessions.ReceiptChecks.of")(function* (cwd: string) {
          const scripts = yield* scriptsIn(cwd)
          const mine = (yield* preferences.get).sessions.checks
          return { scripts, extra: mine.map((one) => ({ prefix: one.prefix, checks: one.checks })) }
        }),
      })
    }),
  )
}
