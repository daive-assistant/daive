import { Refused } from "@daive/sdk/contracts"
import { ChildEnv, PluginContext, PluginFiles } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path, type Stream, SubscriptionRef } from "effect"
import type { PlatformError } from "effect/PlatformError"
import { VsCodeMessages } from "../../messages.ts"
import { PROGRAMS } from "../../shared/index.ts"
import { BESIDE_DEFAULTS, machineSettingsOf } from "../domain/args.ts"
import {
  COPIED_AT_MOST,
  COPIED_FILES,
  fixedKeysOf,
  machineDefaultsOf,
  SNIPPETS,
  SNIPPETS_AT_MOST,
  userFoldersOf,
} from "../domain/mySettings.ts"
import { Programs } from "../ports/Programs.ts"
import { MINE_FILE } from "./MyEditor.ts"

/** Where and when my settings were copied, and from which editor (`code`, `cursor`, …). */
export interface Copied {
  readonly from: string
  readonly at: number
}

/**
 * My settings beside the conversation. The copy goes one way, from my VS Code to Daive's profile
 * (`user-data/User/`): at the first start of code-server, then only when I ask again. Extensions
 * are not copied: those of code-server come from Open VSX, and I choose them. What Daive owns,
 * `user-data/Machine/settings.json`, holds its defaults except the keys my settings fix.
 */
export class MySettings extends Context.Service<
  MySettings,
  {
    /** When my settings were copied last, `null` before; then at every change. */
    readonly copied: Stream.Stream<Copied | null>
    /**
     * Before code-server starts: copies my settings if that was never done, then writes Daive's
     * defaults (`Machine/settings.json`). A copy that cannot be made leaves the profile as it is.
     */
    readonly prepare: Effect.Effect<void, PlatformError>
    /** Copies my settings again, and says how many files it copied. */
    readonly again: Effect.Effect<number, Refused>
  }
>()("vscode/MySettings") {
  static readonly layer = Layer.effect(
    MySettings,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const childEnv = yield* ChildEnv
      const programs = yield* Programs
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const mine = yield* (yield* PluginFiles).file("mine.json", MINE_FILE).pipe(Effect.orDie)
      const initial = yield* mine.read
      const copied = yield* SubscriptionRef.make<Copied | null>(
        initial.from === null || initial.at === null
          ? null
          : { from: initial.from, at: initial.at },
      )

      const userData = path.join(context.dataDirectory, "user-data")
      const profile = path.join(userData, "User")
      const machine = path.join(userData, "Machine", "settings.json")

      /** The text of `file`, `null` when it is not there, not a file, or too big to be mine. */
      const textOf = (file: string) =>
        Effect.gen(function* () {
          const info = yield* fs.stat(file)
          if (info.type !== "File" || Number(info.size) > COPIED_AT_MOST) return null
          return yield* fs.readFileString(file)
        }).pipe(Effect.orElseSucceed(() => null))

      const isFolder = (folder: string) =>
        fs.stat(folder).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.orElseSucceed(() => false),
        )

      /** Daive's defaults, except what the settings of the profile fix. */
      const writeMachine = Effect.gen(function* () {
        const text = yield* textOf(path.join(profile, "settings.json"))
        const fixed = text === null ? [] : fixedKeysOf(text)
        yield* fs.makeDirectory(path.dirname(machine), { recursive: true })
        yield* fs.writeFileString(
          machine,
          machineSettingsOf(machineDefaultsOf(BESIDE_DEFAULTS, fixed)),
        )
      })

      /** Copies what my `program` keeps from `folder` into the profile; how many files. */
      const copyFrom = (folder: string) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(profile, { recursive: true })
          let count = 0
          for (const name of COPIED_FILES) {
            const text = yield* textOf(path.join(folder, name))
            if (text === null) continue
            yield* fs.writeFileString(path.join(profile, name), text)
            count += 1
          }
          // The snippets are mine as a whole: one I deleted goes too.
          const target = path.join(profile, SNIPPETS)
          yield* fs.remove(target, { recursive: true, force: true })
          const names = yield* fs
            .readDirectory(path.join(folder, SNIPPETS))
            .pipe(Effect.orElseSucceed(() => [] as ReadonlyArray<string>))
          for (const name of names.slice(0, SNIPPETS_AT_MOST)) {
            const text = yield* textOf(path.join(folder, SNIPPETS, name))
            if (text === null) continue
            yield* fs.makeDirectory(target, { recursive: true })
            yield* fs.writeFileString(path.join(target, name), text)
            count += 1
          }
          return count
        })

      /** The user data of the editor I use: the first folder of the first editor that has one. */
      const folderOfMine = Effect.gen(function* () {
        const found = yield* programs.find
        // The editor found is mine; with none found, the first that left its folder.
        for (const program of found === null ? PROGRAMS : [found.program]) {
          for (const folder of userFoldersOf(program, childEnv.base.HOME)) {
            if (yield* isFolder(folder)) return { program, folder }
          }
        }
        return null
      })

      /** One copy, and what it leaves: the date, the profile's defaults. `null`: no editor of mine. */
      const copy = Effect.gen(function* () {
        const source = yield* folderOfMine
        if (source === null) return null
        const count = yield* copyFrom(source.folder)
        const now: Copied = { from: source.program, at: Date.now() }
        yield* mine.update((value) => ({ ...value, from: now.from, at: now.at }))
        yield* SubscriptionRef.set(copied, now)
        return count
      })

      return MySettings.of({
        copied: SubscriptionRef.changes(copied),
        prepare: Effect.fn("vscode.MySettings.prepare")(function* () {
          if ((yield* SubscriptionRef.get(copied)) === null) yield* Effect.ignore(copy)
          yield* writeMachine
        })(),
        again: Effect.fn("vscode.MySettings.again")(function* () {
          const count = yield* copy.pipe(
            Effect.mapError(
              () => new Refused({ message: VsCodeMessages.text("refused.settingsFailed") }),
            ),
          )
          if (count === null) {
            return yield* new Refused({ message: VsCodeMessages.text("refused.noSettings") })
          }
          yield* Effect.ignore(writeMachine)
          return count
        })(),
      })
    }),
  )
}
