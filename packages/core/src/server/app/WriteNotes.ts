import { isAbsolute, relative, sep } from "node:path"
import type { ReloadNote } from "@daive/sdk/contracts"
import { Clock, Effect, FileSystem, Layer, Option, Ref, Stream } from "effect"
import { changeOf, isInstalled, type LocalPlugin, type PluginSource } from "../../project/index.ts"
import { AppInfo, DevChannel } from "../platform/index.ts"
import { Plugins, type Swap } from "../plugins/index.ts"
import { AFTER_WRITE_WAIT_MS, WriteNotes } from "../sessions/index.ts"

/**
 * What a swap tells of a write, for the model and the conversation: `null` for a restart, which
 * the session does not outlive.
 */
export const noteOfSwap = (swap: Swap, name: string): ReloadNote | null =>
  swap.outcome === "restart"
    ? null
    : {
        plugin: swap.plugin,
        name,
        outcome: swap.outcome,
        ms: swap.ms,
        error: swap.error,
        busy: swap.busy.map(({ kind, label, since, href }) => ({ kind, label, since, href })),
        storeChanged: swap.storeChanged,
      }

/**
 * The adapter of `WriteNotes`, which reads the plugins' swaps. The plugins sit above the
 * sessions in the composition, so `WriteNotesLive` gives the port with an empty holder and
 * `FillWriteNotes`, above the plugins, fills it once they exist: before then no write is told.
 */
export class WriteNotesHolder {
  readonly plugins = Ref.makeUnsafe<Option.Option<Plugins["Service"]>>(Option.none())
}

/** A real path when there is one: Node resolves modules, and the command its files, to them. */
const realOf = (fs: FileSystem.FileSystem, path: string) =>
  fs.realPath(path).pipe(Effect.orElseSucceed(() => path))

/**
 * The innermost of `plugins` whose folder holds `path`, with `path` from that folder: what the
 * command's watch of that folder gives, so that `changeOf` reads both the same.
 */
const insideOf = (
  path: string,
  plugins: ReadonlyArray<LocalPlugin>,
): { readonly folder: string; readonly file: string } | null => {
  let found: { readonly folder: string; readonly file: string } | null = null
  for (const plugin of plugins) {
    const file = relative(plugin.directory, path)
    if (file === "" || file === ".." || file.startsWith(`..${sep}`) || isAbsolute(file)) continue
    if (found === null || plugin.directory.length > found.folder.length) {
      found = { folder: plugin.directory, file }
    }
  }
  return found
}

/**
 * What Daive did with a write: only for a server a `daive` command watches (`DevChannel.watched`),
 * and a file that `changeOf` reloads (the same table as the command's, in the mode of this app:
 * `sandbox` or `dev`). Then the end of the swap of its plugin that began after the write, waited
 * for `AFTER_WRITE_WAIT_MS` at most from the write; a swap still under way then is `reloading`,
 * and none begun is nothing: Daive says only what it saw.
 */
export const WriteNotesLive = (holder: WriteNotesHolder, sources: ReadonlyArray<PluginSource>) =>
  Layer.effect(
    WriteNotes,
    Effect.gen(function* () {
      const channel = yield* DevChannel
      const fs = yield* FileSystem.FileSystem
      const mode = (yield* AppInfo).mode === "sandbox" ? "sandbox" : "dev"
      /** The project's own plugins, by their real folders, read once. */
      const locals = yield* Effect.cached(
        Effect.forEach(sources, (source) =>
          Effect.map(
            realOf(fs, source.directory),
            (directory): LocalPlugin => ({
              id: source.id,
              directory,
              server: source.entries.server !== undefined,
            }),
          ),
        ).pipe(Effect.map((all) => all.filter((plugin) => !isInstalled(plugin.directory)))),
      )
      const nameOf = (id: string) => sources.find((source) => source.id === id)?.manifest.name ?? id

      return WriteNotes.of({
        noteOf: Effect.fn("app.WriteNotes.noteOf")(function* (file: string, at: number) {
          if (!channel.watched) return null
          const found = yield* Ref.get(holder.plugins)
          if (Option.isNone(found)) return null
          const plugins = found.value
          const real = yield* realOf(fs, file)
          const all = yield* locals
          // The command watches each local plugin's folder, and reads a path from it.
          const inside = insideOf(real, all)
          if (inside === null) return null
          const change = changeOf(inside.folder, inside.file, all, mode)
          if (change._tag !== "Reload") return null
          const id = change.plugin
          return yield* Effect.scoped(
            Effect.gen(function* () {
              // When a swap of it began, seen while waiting: one under way at the write is not.
              const began = yield* Ref.make<number | null>(null)
              const was = yield* Ref.make<boolean | null>(null)
              yield* plugins.swapping.pipe(
                Stream.runForEach((ids) =>
                  Effect.gen(function* () {
                    const now = ids.has(id)
                    if ((yield* Ref.get(was)) === false && now) {
                      yield* Ref.set(began, yield* Clock.currentTimeMillis)
                    }
                    yield* Ref.set(was, now)
                  }),
                ),
                Effect.forkScoped,
              )
              const left = at + AFTER_WRITE_WAIT_MS - (yield* Clock.currentTimeMillis)
              const ended = yield* plugins.swaps.pipe(
                Stream.filter((swap) => swap.plugin === id && swap.startedAt >= at),
                Stream.runHead,
                Effect.timeoutOption(Math.max(0, left)),
                Effect.map(Option.flatten),
              )
              if (Option.isSome(ended)) return noteOfSwap(ended.value, nameOf(id))
              const since = yield* Ref.get(began)
              if (since === null) return null
              return {
                plugin: id,
                name: nameOf(id),
                outcome: "reloading",
                ms: (yield* Clock.currentTimeMillis) - since,
                error: null,
                busy: [],
                storeChanged: false,
              } satisfies ReloadNote
            }),
          )
        }),
      })
    }),
  )

export const FillWriteNotes = (holder: WriteNotesHolder) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      yield* Ref.set(holder.plugins, Option.some(yield* Plugins))
    }),
  )
