import type { AppMode } from "@daive/sdk/contracts"
import { ChildEnv, PluginContext } from "@daive/sdk/server"
import { Context, Duration, Effect, FileSystem, Layer, Path, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { PROGRAMS, type Program } from "../../shared/index.ts"
import { serverPlacesOf } from "../domain/args.ts"

/** How long a program may take to answer: its version, or opening a file. */
export const PROGRAM_TIMEOUT = Duration.seconds(15)

/** Where a program may be found: a file that runs it. */
export interface Place {
  readonly program: Program
  readonly path: string
}

/** A program found, with what it says of its version. */
export interface FoundProgram extends Place {
  readonly version: string | null
}

/** What each program is called where it is shown. */
export const PROGRAM_NAMES: Readonly<Record<Program, string>> = {
  code: "Visual Studio Code",
  cursor: "Cursor",
  "code-insiders": "Visual Studio Code - Insiders",
  codium: "VSCodium",
}

/** The applications' own launchers on macOS, under `/Applications` or the home's. */
const APPLICATIONS: Readonly<Record<Program, string>> = {
  code: "Visual Studio Code.app/Contents/Resources/app/bin/code",
  cursor: "Cursor.app/Contents/Resources/app/bin/cursor",
  "code-insiders": "Visual Studio Code - Insiders.app/Contents/Resources/app/bin/code-insiders",
  codium: "VSCodium.app/Contents/Resources/app/bin/codium",
}

/**
 * Where the programs are looked for, in order: each of `PROGRAMS` in the absolute folders of
 * `pathVariable` (the `PATH` of `ChildEnv.base`), then, in `production` only, the known places
 * (`/Applications/…/bin/code` and the home's). Never a known place in `test` or `sandbox`: they
 * never reach the editor of this machine. Pure.
 */
export const placesOf = (
  mode: AppMode,
  pathVariable: string | undefined,
  home: string | undefined,
): ReadonlyArray<Place> => {
  const folders = (pathVariable ?? "")
    .split(":")
    .filter((folder) => folder.startsWith("/"))
    .map((folder) => folder.replace(/\/+$/, ""))
  const onPath = PROGRAMS.flatMap((program) =>
    folders.map((folder) => ({ program, path: `${folder}/${program}` })),
  )
  if (mode !== "production") return onPath
  const roots = [
    "/Applications",
    ...(home?.startsWith("/") === true ? [`${home}/Applications`] : []),
  ]
  const known = PROGRAMS.flatMap((program) =>
    roots.map((root) => ({ program, path: `${root}/${APPLICATIONS[program]}` })),
  )
  return [...onPath, ...known]
}

/** The program that serves VS Code to a browser, beside the conversation. */
export const SERVER_PROGRAM = "code-server"

/**
 * Where `code-server` is looked for, in order: the absolute folders of `pathVariable`, then, in
 * `production` only, the known places (`/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`).
 * Pure.
 */
export const serverPathsOf = (
  mode: AppMode,
  pathVariable: string | undefined,
  home: string | undefined,
): ReadonlyArray<string> => {
  const onPath = (pathVariable ?? "")
    .split(":")
    .filter((folder) => folder.startsWith("/"))
    .map((folder) => `${folder.replace(/\/+$/, "")}/${SERVER_PROGRAM}`)
  return mode === "production" ? [...onPath, ...serverPlacesOf(home)] : onPath
}

/** What a program printed, and whether it ended well. */
export interface Printed {
  readonly ok: boolean
  readonly text: string
}

/** The first line of what `--version` printed, `null` when it printed nothing. */
export const versionOf = (printed: string): string | null => {
  const first = printed.split(/\r?\n/)[0]?.trim() ?? ""
  return first === "" ? null : first.slice(0, 64)
}

/** The editors of this machine: finding one, and running it. */
export class Programs extends Context.Service<
  Programs,
  {
    /** The first program found (`placesOf`), with its version; `null` when none is there. */
    readonly find: Effect.Effect<FoundProgram | null>
    /**
     * Runs `program` with `args`, no shell, with `ChildEnv.base` and `env` alone, 15 s at most:
     * whether it ended well.
     */
    readonly run: (
      program: Place,
      args: ReadonlyArray<string>,
      env?: Readonly<Record<string, string>>,
    ) => Effect.Effect<boolean>
    /** The first `code-server` found (`serverPathsOf`), by its path; `null` when none is there. */
    readonly findServer: Effect.Effect<string | null>
    /**
     * Runs the program at `path` with `args`, no shell, with `ChildEnv.base` and `env` alone, 15 s
     * at most: what it printed, and whether it ended well.
     */
    readonly output: (
      path: string,
      args: ReadonlyArray<string>,
      env?: Readonly<Record<string, string>>,
    ) => Effect.Effect<Printed>
  }
>()("vscode/Programs") {
  static readonly layer = Layer.effect(
    Programs,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const childEnv = yield* ChildEnv
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path

      const command = (
        program: Pick<Place, "path">,
        args: ReadonlyArray<string>,
        env: Readonly<Record<string, string>> = {},
      ) =>
        ChildProcess.make(program.path, [...args], {
          cwd: path.dirname(program.path),
          env: { ...childEnv.base, ...env },
          extendEnv: false,
          stdin: "ignore",
        })

      const isFile = (file: string) =>
        fs.stat(file).pipe(
          Effect.map((info) => info.type === "File" || info.type === "SymbolicLink"),
          Effect.orElseSucceed(() => false),
        )

      const version = (program: Place) =>
        spawner.string(command(program, ["--version"])).pipe(
          Effect.timeout(PROGRAM_TIMEOUT),
          Effect.map(versionOf),
          Effect.orElseSucceed(() => null),
        )

      return Programs.of({
        find: Effect.fn("vscode.Programs.find")(function* () {
          for (const place of placesOf(context.mode, childEnv.base.PATH, childEnv.base.HOME)) {
            if (yield* isFile(place.path)) return { ...place, version: yield* version(place) }
          }
          return null
        })(),
        run: Effect.fn("vscode.Programs.run")(function* (program, args, env) {
          return yield* spawner.exitCode(command(program, args, env)).pipe(
            Effect.timeout(PROGRAM_TIMEOUT),
            Effect.map((code) => code === 0),
            Effect.orElseSucceed(() => false),
          )
        }),
        findServer: Effect.fn("vscode.Programs.findServer")(function* () {
          for (const place of serverPathsOf(context.mode, childEnv.base.PATH, childEnv.base.HOME)) {
            if (yield* isFile(place)) return place
          }
          return null
        })(),
        output: Effect.fn("vscode.Programs.output")(function* (program, args, env) {
          return yield* Effect.scoped(
            Effect.gen(function* () {
              const handle = yield* spawner.spawn(command({ path: program }, args, env))
              const [text, code] = yield* Effect.all(
                [Stream.mkString(Stream.decodeText(handle.all)), handle.exitCode],
                { concurrency: 2 },
              )
              return { ok: code === 0, text }
            }),
          ).pipe(
            Effect.timeout(PROGRAM_TIMEOUT),
            Effect.orElseSucceed((): Printed => ({ ok: false, text: "" })),
          )
        }),
      })
    }),
  )
}
