import { constants } from "node:fs"
import { chmod, copyFile, realpath, rm, stat, writeFile } from "node:fs/promises"
import { platform } from "node:os"
import { dirname, join } from "node:path"
import { literal, type Text, WorkspacesMessages } from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { CloneFailed, Cloner } from "../ports/Cloner.ts"

/** A folder takes at most this long to clone; beyond, it is left out. */
const CLONE_AT_MOST = "60 seconds"
/** Up to this size a file is cloned or copied; beyond, cloned or refused. */
const COPY_AT_MOST = 1024 * 1024

const reasonOf = (error: unknown): Text =>
  literal(
    error !== null && typeof error === "object" && "code" in error
      ? String((error as { readonly code: unknown }).code)
      : error instanceof Error
        ? (error.message.split("\n")[0] ?? "error")
        : "error",
  )

/** A mount point and the type of its file system, as `/sbin/mount` lists it. */
export interface Mount {
  readonly point: string
  readonly type: string
}

/** `/dev/disk3s1 on /System/Volumes/Data (apfs, local, journaled)` → its point and type. */
export const mountsOf = (text: string): ReadonlyArray<Mount> =>
  text.split("\n").flatMap((line) => {
    const match = / on (.+) \(([^,)]+)/.exec(line)
    return match === null ? [] : [{ point: match[1] ?? "", type: (match[2] ?? "").trim() }]
  })

/** The mount `path` lies on: the longest point it is under. */
export const mountOf = (mounts: ReadonlyArray<Mount>, path: string): Mount | undefined =>
  mounts
    .filter(
      (mount) => mount.point === "/" || path === mount.point || path.startsWith(`${mount.point}/`),
    )
    .toSorted((a, b) => b.point.length - a.point.length)[0]

/** How a folder is cloned here, never copied: `cp` with its clone flag, `null` elsewhere. */
const cloneCommand = (
  from: string,
  to: string,
): readonly [string, ReadonlyArray<string>] | null => {
  switch (platform()) {
    case "darwin":
      // `-c` falls back to a full copy where the disk cannot clone: the probe (`whyNot`) is asked
      // first, so that it never does.
      return ["/bin/cp", ["-c", "-R", "-P", "--", from, to]]
    case "linux":
      return ["cp", ["-R", "-P", "--reflink=always", "--", from, to]]
    default:
      return null
  }
}

/**
 * The real `Cloner`: `fs.copyFile` with `COPYFILE_FICLONE_FORCE` for the probe and the large files
 * (on macOS, where Node cannot force a clone, the type of the disk: APFS clones),
 * `cp` with its clone flag for a folder (through `ChildProcessSpawner`, the environment of
 * `ChildEnv.base`, whose `PATH` keeps absolute folders only, `extendEnv: false`, paths as
 * arguments, never a shell).
 */
export const NodeCloner = {
  layer: Layer.effect(
    Cloner,
    Effect.gen(function* () {
      const childEnv = yield* ChildEnv
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      /** The probe's answer by pair of disks. */
      const answers = new Map<string, Text | null>()

      const failed = (message: Text, timedOut = false) => new CloneFailed({ message, timedOut })

      /**
       * The type of the file system each mount point of this Mac holds (`/sbin/mount`): Node clones
       * no file on macOS without falling back to a copy, so the probe reads the type instead.
       */
      const mountTypes = Effect.scoped(
        Effect.gen(function* () {
          const handle = yield* spawner.spawn(
            ChildProcess.make("/sbin/mount", [], {
              env: { ...childEnv.base },
              extendEnv: false,
              stdin: "ignore",
              stderr: "ignore",
            }),
          )
          const text = yield* handle.stdout.pipe(Stream.decodeText(), Stream.mkString)
          yield* handle.exitCode
          return mountsOf(text)
        }),
      ).pipe(
        Effect.timeoutOption("5 seconds"),
        Effect.map(Option.getOrElse((): ReadonlyArray<Mount> => [])),
        Effect.orElseSucceed((): ReadonlyArray<Mount> => []),
      )

      /** On macOS, whether both folders lie on APFS, which clones. */
      const onApfs = (folders: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const mounts = yield* mountTypes
          const reals = yield* Effect.promise(() =>
            Promise.all(folders.map((folder) => realpath(folder).catch(() => folder))),
          )
          return reals.every((real) => mountOf(mounts, real)?.type === "apfs")
        })

      const probe = (from: string, into: string) =>
        Effect.promise(async () => {
          const name = `.daive-clone-probe-${process.pid}-${Date.now()}`
          const source = join(from, name)
          const target = join(into, name)
          try {
            await writeFile(source, "daive")
            await copyFile(
              source,
              target,
              constants.COPYFILE_FICLONE_FORCE | constants.COPYFILE_EXCL,
            )
            return true
          } catch {
            return false
          } finally {
            await rm(source, { force: true }).catch(() => undefined)
            await rm(target, { force: true }).catch(() => undefined)
          }
        })

      const whyNot = Effect.fn("workspaces.Cloner.whyNot")(function* (from: string, into: string) {
        if (cloneCommand(from, into) === null) return WorkspacesMessages.text("noClone.system")
        const devices = yield* Effect.promise(() =>
          Promise.all([stat(from), stat(into)]).then(
            ([a, b]) => [a.dev, b.dev] as const,
            () => null,
          ),
        )
        if (devices === null) return WorkspacesMessages.text("noClone.disk")
        if (devices[0] !== devices[1]) return WorkspacesMessages.text("noClone.otherDisk")
        const key = `${devices[0]}:${devices[1]}`
        if (answers.has(key)) return answers.get(key) ?? null
        const clones =
          platform() === "darwin" ? yield* onApfs([from, into]) : yield* probe(from, into)
        const answer = clones ? null : WorkspacesMessages.text("noClone.disk")
        answers.set(key, answer)
        return answer
      })

      const clone = Effect.fn("workspaces.Cloner.clone")(function* (from: string, to: string) {
        const command = cloneCommand(from, to)
        if (command === null) return yield* failed(WorkspacesMessages.text("noClone.system"))
        const [file, args] = command
        const exit = yield* Effect.scoped(
          Effect.gen(function* () {
            const handle = yield* spawner.spawn(
              ChildProcess.make(file, [...args], {
                env: { ...childEnv.base },
                extendEnv: false,
                stdin: "ignore",
                stdout: "ignore",
                stderr: "ignore",
              }),
            )
            return Number(yield* handle.exitCode)
          }),
        ).pipe(
          Effect.mapError((error) => failed(reasonOf(error))),
          Effect.timeoutOption(CLONE_AT_MOST),
        )
        if (Option.isNone(exit)) {
          return yield* failed(WorkspacesMessages.text("skip.slow"), true)
        }
        if (exit.value !== 0) return yield* failed(literal(`cp exited with ${exit.value}`))
      })

      const copy = Effect.fn("workspaces.Cloner.copy")(function* (from: string, to: string) {
        const size = yield* Effect.tryPromise({
          try: () => stat(from).then((info) => info.size),
          catch: (error) => failed(reasonOf(error)),
        })
        // Large: cloned or refused. Node cannot force a clone on macOS: there, the disk is asked.
        const large = size > COPY_AT_MOST
        if (large && platform() === "darwin") {
          const why = yield* whyNot(dirname(from), dirname(to))
          if (why !== null) return yield* failed(why)
        }
        yield* Effect.tryPromise({
          try: async () => {
            const info = await stat(from)
            await copyFile(
              from,
              to,
              constants.COPYFILE_EXCL |
                (large && platform() !== "darwin"
                  ? constants.COPYFILE_FICLONE_FORCE
                  : constants.COPYFILE_FICLONE),
            )
            // Its mode as it was: a `.env.local` in 0600 stays so.
            await chmod(to, info.mode & 0o7777)
          },
          catch: (error) => failed(reasonOf(error)),
        })
      })

      return Cloner.of({ whyNot, clone, copy })
    }),
  ),
}
