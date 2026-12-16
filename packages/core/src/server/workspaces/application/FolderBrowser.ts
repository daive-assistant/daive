import { type FolderListing, type Refused, WorkspacesMessages } from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path } from "effect"
import { Confinement } from "../../platform/index.ts"
import { refused } from "./refusals.ts"

/** At most this many folders are listed. */
const FOLDERS_AT_MOST = 1000

/**
 * The folders of this machine, for the "Add a workspace" browser: the visible
 * sub-folders of one folder, sorted by name, each marked when it is a git repository. It reads
 * names only, never a file's content, and never beyond what `Confinement` allows (a sandbox's
 * home): there the listing has no parent.
 */
export class FolderBrowser extends Context.Service<
  FolderBrowser,
  {
    /** `null`: the person's home folder. `~` stands for it. */
    readonly list: (path: string | null) => Effect.Effect<FolderListing, Refused>
  }
>()("@daive/core/server/workspaces/FolderBrowser") {
  static readonly layer = Layer.effect(
    FolderBrowser,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const childEnv = yield* ChildEnv
      const confinement = yield* Confinement
      const home = childEnv.base.HOME ?? "/"

      const isFolder = (target: string) =>
        fs.stat(target).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.orElseSucceed(() => false),
        )
      const isRepository = (target: string) =>
        fs.exists(path.join(target, ".git")).pipe(Effect.orElseSucceed(() => false))

      return FolderBrowser.of({
        list: Effect.fn("workspaces.FolderBrowser.list")((given) =>
          Effect.gen(function* () {
            const raw = (given ?? "~").trim() || "~"
            const expanded =
              raw === "~" ? home : raw.startsWith("~/") ? path.join(home, raw.slice(2)) : raw
            if (!path.isAbsolute(expanded)) {
              return yield* refused(WorkspacesMessages.text("pathRelative"), "path")
            }
            // Resolved, as workspaces are stored: `/var/…` and `/private/var/…` are one folder.
            const folder = yield* fs
              .realPath(path.resolve(expanded))
              .pipe(Effect.mapError(() => refused(WorkspacesMessages.text("pathMissing"), "path")))
            const info = yield* fs
              .stat(folder)
              .pipe(Effect.mapError(() => refused(WorkspacesMessages.text("pathMissing"), "path")))
            if (info.type !== "Directory") {
              return yield* refused(WorkspacesMessages.text("notFolder"), "path")
            }
            yield* confinement
              .check(folder)
              .pipe(Effect.mapError((error) => refused(error.message, "path")))
            const names = yield* fs
              .readDirectory(folder)
              .pipe(Effect.mapError(() => refused(WorkspacesMessages.text("unreadable"), "path")))
            const visible = names
              .filter((name) => !name.startsWith("."))
              .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }))
            const folders = yield* Effect.forEach(
              visible,
              (name) =>
                Effect.gen(function* () {
                  const target = path.join(folder, name)
                  if (!(yield* isFolder(target))) return []
                  return [{ name, isRepository: yield* isRepository(target) }]
                }),
              { concurrency: 16 },
            )
            const parent = path.dirname(folder)
            const reachable = parent !== folder && (yield* confinement.allows(parent))
            return {
              path: folder,
              parent: reachable ? parent : null,
              isRepository: yield* isRepository(folder),
              folders: folders.flat().slice(0, FOLDERS_AT_MOST),
            }
          }),
        ),
      })
    }),
  )
}
