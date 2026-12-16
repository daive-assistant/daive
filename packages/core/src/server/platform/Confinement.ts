import { PlatformMessages, Refused } from "@daive/sdk/contracts"
import { Context, Effect, FileSystem, Layer, Path } from "effect"
import { AppInfo } from "./AppInfo.ts"
import { isWithin } from "./paths.ts"

/**
 * Where the paths a person (or a plugin, or Claude Code's past sessions) gives may lead: the folder
 * browser, a new workspace, a worktrees root, a session's folder, a path completion. A sandbox
 * stays inside its own home, so that a made-up world never acts on a real repository; the real app
 * and the tests reach every folder.
 */
export class Confinement extends Context.Service<
  Confinement,
  {
    /** The folder every path must lie in, resolved; `null`: none. */
    readonly root: string | null
    /** Whether `path` (absolute) leads inside `root`, `..` and links followed as the system does. */
    readonly allows: (path: string) => Effect.Effect<boolean>
    /** `path` refused when it leads outside `root`. */
    readonly check: (path: string) => Effect.Effect<void, Refused>
  }
>()("@daive/core/server/platform/Confinement") {
  /** No bound: the real app's, and the tests'. */
  static readonly none: Layer.Layer<Confinement> = Layer.sync(Confinement, () => UNBOUND)

  /** The bound of `AppInfo`'s mode: a sandbox stays inside its home, any other mode has none. */
  static readonly layer: Layer.Layer<
    Confinement,
    never,
    AppInfo | FileSystem.FileSystem | Path.Path
  > = Layer.effect(
    Confinement,
    Effect.gen(function* () {
      const info = yield* AppInfo
      return info.mode === "sandbox" ? yield* Confinement.within(info.home) : UNBOUND
    }),
  )

  /** Every path inside `home` (resolved once), none outside. */
  static readonly within = (home: string) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = yield* fs.realPath(home).pipe(Effect.orElseSucceed(() => path.resolve(home)))

      /**
       * `target` as the system reads it: each part in turn, a link replaced by where it leads, `..`
       * the parent of what came before (never a lexical shortcut, which a link would defeat). A
       * part that does not exist is kept as written, and so is the rest.
       */
      const resolved = (target: string) =>
        Effect.gen(function* () {
          let current = path.parse(target).root
          for (const part of target.split(path.sep)) {
            if (part === "" || part === ".") continue
            if (part === "..") {
              current = path.dirname(current)
              continue
            }
            const next = path.join(current, part)
            current = yield* fs.realPath(next).pipe(Effect.orElseSucceed(() => next))
          }
          return current
        })

      const allows = Effect.fn("platform.Confinement.allows")(function* (target: string) {
        if (!path.isAbsolute(target)) return false
        return isWithin(yield* resolved(target), root)
      })

      return Confinement.of({
        root,
        allows,
        check: Effect.fn("platform.Confinement.check")(function* (target: string) {
          if (yield* allows(target)) return
          return yield* new Refused({
            message: PlatformMessages.text("outsideSandbox", { path: target }),
          })
        }),
      })
    })
}

const UNBOUND: Confinement["Service"] = {
  root: null,
  allows: () => Effect.succeed(true),
  check: () => Effect.void,
}
