import { fileURLToPath } from "node:url"
import { PluginContext } from "@daive/sdk/server"
import { Context, Effect, FileSystem, Layer, Path } from "effect"
import { CompanionMessages } from "../../messages.ts"
import {
  companionPackageOf,
  moduleOf,
  type CompanionPackage as Package,
  runtimeUrlsOf,
  wordsOf,
} from "../domain/manifest.ts"
import { vsixOf } from "../domain/vsix.ts"

/** The `.vsix` of a hash, in the plugin's data folder: named by what it holds. */
export const vsixNameOf = (hash: string): string => `daive-companion-${hash}.vsix`

/** The Daive extension of this Daive: its package, read once, and its `.vsix` on the disk. */
export class CompanionPackage extends Context.Service<
  CompanionPackage,
  {
    /** The package: its files and its hash. */
    readonly package: Effect.Effect<Package>
    /** The `.vsix` of the package in the data folder, written when it is not there yet. */
    readonly vsix: Effect.Effect<string>
  }
>()("vscode/CompanionPackage") {
  static readonly layer = Layer.effect(
    CompanionPackage,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path

      // The runtime's modules, found by their URL: `.ts` in a checkout, `.js` in a package.
      const built = yield* Effect.cached(
        Effect.gen(function* () {
          const modules: Record<string, string> = {}
          for (const [name, url] of Object.entries(runtimeUrlsOf(import.meta.url))) {
            const source = yield* fs.readFileString(fileURLToPath(url))
            modules[name] = moduleOf(source, url.endsWith(".ts"))
          }
          return companionPackageOf(modules, wordsOf(CompanionMessages))
        }).pipe(Effect.orDie),
      )

      return CompanionPackage.of({
        package: Effect.fn("vscode.CompanionPackage.package")(function* () {
          return yield* built
        })(),
        vsix: Effect.fn("vscode.CompanionPackage.vsix")(function* () {
          const { hash, files } = yield* built
          const file = path.join(context.dataDirectory, vsixNameOf(hash))
          if (yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false))) return file
          yield* fs.makeDirectory(context.dataDirectory, { recursive: true })
          // The packages of other hashes go: one is enough.
          for (const name of yield* fs.readDirectory(context.dataDirectory)) {
            if (/^daive-companion-[0-9a-f]{12}\.vsix$/.test(name) && name !== vsixNameOf(hash)) {
              yield* fs.remove(path.join(context.dataDirectory, name)).pipe(Effect.ignore)
            }
          }
          const written = `${file}.${Date.now()}.tmp`
          yield* fs.writeFile(written, vsixOf(files))
          yield* fs.rename(written, file)
          return file
        }, Effect.orDie)(),
      })
    }),
  )
}
