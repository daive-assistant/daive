import { randomUUID } from "node:crypto"
import { Refused, type Text } from "@daive/sdk/contracts"
import {
  ChildEnv,
  LoopbackGate,
  PluginContext,
  PluginFiles,
  type RunningProcess,
  ServedProcess,
} from "@daive/sdk/server"
import {
  Context,
  Effect,
  Exit,
  FileSystem,
  Layer,
  Path,
  Schema,
  Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { VsCodeMessages } from "../../messages.ts"
import { type Beside, MIN_CODE_SERVER } from "../../shared/index.ts"
import { CompanionSocket } from "../adapters/CompanionSocket.ts"
import {
  BESIDE_DEFAULTS,
  type BesidePaths,
  besidePathsOf,
  CODE_SERVER_COOKIES,
  CODE_SERVER_YAML,
  framePathOf,
  installArgsOf,
  isOlder,
  machineSettingsOf,
  serveArgsOf,
  serverVersionOf,
  versionArgsOf,
} from "../domain/args.ts"
import { COMPANION_NAME, COMPANION_PUBLISHER } from "../domain/manifest.ts"
import { Programs } from "../ports/Programs.ts"
import { CompanionPackage } from "./CompanionPackage.ts"
import { Companions } from "./Companions.ts"

/** `gate.json`: the port of the last door, asked for again at each start, so that the origin stays. */
const Gate = Schema.Struct({ version: Schema.Literal(1), port: Schema.NullOr(Schema.Int) })
const GATE_FILE = { schema: Gate, version: 1, empty: { version: 1, port: null } } as const

/** How long code-server may take to answer its health once started. */
const READY_WITHIN = "60 seconds"
/** With nobody looking and nothing busy, it stops after this. */
const IDLE_AFTER = "10 minutes"
/** With nobody looking, it stops after this, busy or not. */
const BUSY_AT_MOST = "3 hours"

/** The scrubbed end of what code-server wrote, when the refusal of its start says it. */
export const detailOf = (message: Text): string | null => {
  if (!("key" in message)) return null
  const output = message.params?.output
  return typeof output === "string" && output.trim() !== "" ? output : null
}

/** code-server found, and the version it says. */
interface Found {
  readonly program: string
  readonly version: string
}

/** What looking for code-server came to. */
type Looked =
  | { readonly _tag: "Found"; readonly found: Found }
  | { readonly _tag: "Missing" }
  | { readonly _tag: "TooOld"; readonly found: string; readonly needed: string }

/** code-server as it runs now: its process, the door in front of it, the scope that holds both. */
interface Running {
  readonly run: string
  readonly scope: Scope.Closeable
  readonly child: RunningProcess
  readonly port: number
  readonly secret: string
}

/**
 * VS Code beside the conversation: one code-server for every folder, supervised by the core
 * (`ServedProcess`), reached through a door on `127.0.0.1` (`LoopbackGate`). Started once for
 * whoever asks first, the others waiting for the same start; stopped by my click, with the plugin,
 * or on its own once nobody has looked at it for 10 minutes (3 hours when a terminal is busy).
 */
export class BesideEditor extends Context.Service<
  BesideEditor,
  {
    /** Where it is, once code-server was looked for, then at every change. */
    readonly state: Stream.Stream<Beside>
    /** Looks for code-server again, unless it runs. */
    readonly look: Effect.Effect<void>
    /**
     * Starts it when it does not run, and says where a page frames `folder` (an absolute folder,
     * checked already): the door's port and the path behind it. Refused when code-server is
     * missing, too old, or did not start.
     */
    readonly open: (
      folder: string,
    ) => Effect.Effect<{ readonly port: number; readonly path: string }, Refused>
    /** Stops it, with its terminals. Nothing when it does not run. */
    readonly stop: Effect.Effect<void>
  }
>()("vscode/BesideEditor") {
  static readonly layer = Layer.effect(
    BesideEditor,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const childEnv = yield* ChildEnv
      const served = yield* ServedProcess
      const gates = yield* LoopbackGate
      const programs = yield* Programs
      const companions = yield* Companions
      const socket = yield* CompanionSocket
      const companion = yield* CompanionPackage
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const gateFile = yield* (yield* PluginFiles).file("gate.json", GATE_FILE).pipe(Effect.orDie)
      const layerScope = yield* Effect.scope

      const paths: BesidePaths = besidePathsOf(context.dataDirectory, {
        editor: socket.socketPath("editor.sock"),
        ipc: socket.socketPath("ipc.sock"),
      })
      const state = yield* SubscriptionRef.make<Beside | undefined>(undefined)
      const starting = yield* Semaphore.make(1)
      let running: Running | null = null

      const looking: Effect.Effect<Looked> = Effect.gen(function* () {
        const program = yield* programs.findServer
        if (program === null) return { _tag: "Missing" }
        yield* fs.makeDirectory(context.dataDirectory, { recursive: true }).pipe(Effect.ignore)
        yield* fs.writeFileString(paths.config, CODE_SERVER_YAML).pipe(Effect.ignore)
        const printed = yield* programs.output(program, versionArgsOf(paths))
        const version = printed.ok ? serverVersionOf(printed.text) : null
        // A program that cannot say its version cannot be started either.
        if (version === null) return { _tag: "Missing" }
        if (isOlder(version, MIN_CODE_SERVER)) {
          return { _tag: "TooOld", found: version, needed: MIN_CODE_SERVER }
        }
        return { _tag: "Found", found: { program, version } }
      })

      /** The state a look leaves when nothing runs. */
      const stateOfLook = (looked: Looked, before: Beside | undefined): Beside => {
        switch (looked._tag) {
          case "Missing":
            return { _tag: "Missing" }
          case "TooOld":
            return { _tag: "TooOld", found: looked.found, needed: looked.needed }
          case "Found":
            return before?._tag === "Stopped" ? before : { _tag: "Stopped", at: null, idle: false }
        }
      }

      const look = starting.withPermit(
        Effect.gen(function* () {
          if (running !== null) return
          const looked = yield* looking
          yield* SubscriptionRef.update(state, (before) => stateOfLook(looked, before))
        }),
      )

      /** Whether the extension of this Daive is in code-server's profile already. */
      const installed = (hash: string) =>
        Effect.gen(function* () {
          const names = yield* fs.readDirectory(paths.extensions)
          for (const name of names) {
            if (!name.startsWith(`${COMPANION_PUBLISHER}.${COMPANION_NAME}`)) continue
            const text = yield* fs.readFileString(path.join(paths.extensions, name, "package.json"))
            const manifest = JSON.parse(text) as { readonly daive?: { readonly hash?: unknown } }
            if (manifest.daive?.hash === hash) return true
          }
          return false
        }).pipe(Effect.orElseSucceed(() => false))

      /** The profile as Daive starts it: its folders, `Machine/settings.json`, the extension. */
      const prepare = (program: string) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(path.join(paths.userData, "Machine"), { recursive: true })
          yield* fs.makeDirectory(paths.extensions, { recursive: true })
          yield* fs.writeFileString(paths.config, CODE_SERVER_YAML)
          yield* fs.writeFileString(
            path.join(paths.userData, "Machine", "settings.json"),
            machineSettingsOf(BESIDE_DEFAULTS),
          )
          const { hash } = yield* companion.package
          if (yield* installed(hash)) return true
          const added = yield* programs.output(program, installArgsOf(paths, yield* companion.vsix))
          return added.ok
        }).pipe(Effect.orElseSucceed(() => false))

      const fail = (message: Text, detail: string | null) =>
        Effect.andThen(
          SubscriptionRef.set(state, { _tag: "Failed", message, detail }),
          Effect.fail(new Refused({ message })),
        )

      /** Once it ended, whoever ended it: the door closes, and the state says when and why. */
      const watch = (now: Running) =>
        Effect.gen(function* () {
          const end = yield* now.child.ended
          yield* starting.withPermit(
            Effect.gen(function* () {
              if (running?.run !== now.run) return
              running = null
              yield* Scope.close(now.scope, Exit.void)
              yield* SubscriptionRef.set(state, {
                _tag: "Stopped",
                at: Date.now(),
                idle: end._tag === "Idle",
              })
            }),
          )
        }).pipe(Effect.forkIn(layerScope))

      const start = Effect.gen(function* () {
        if (running !== null) return running
        const before = yield* SubscriptionRef.get(state)
        const looked = yield* looking
        if (looked._tag !== "Found") {
          yield* SubscriptionRef.set(state, stateOfLook(looked, before))
          return yield* new Refused({
            message:
              looked._tag === "Missing"
                ? VsCodeMessages.text("beside.missing")
                : VsCodeMessages.text("beside.tooOld", {
                    found: looked.found,
                    needed: looked.needed,
                  }),
          })
        }
        yield* SubscriptionRef.set(state, { _tag: "Starting", since: Date.now() })
        if (!(yield* prepare(looked.found.program))) {
          return yield* fail(VsCodeMessages.text("beside.notPrepared"), null)
        }
        const scope = yield* Scope.fork(layerScope)
        const connections = yield* SubscriptionRef.make(0)
        const started = yield* Effect.gen(function* () {
          const child = yield* served.start({
            name: "code-server",
            command: looked.found.program,
            args: serveArgsOf(paths),
            env: childEnv.forScript({
              DAIVE_COMPANION_DIR: socket.rendezvous,
              DAIVE_COMPANION_BESIDE: "1",
            }),
            cwd: context.dataDirectory,
            socket: paths.editorSocket,
            health: "/healthz",
            ready: READY_WITHIN,
            idle: {
              open: SubscriptionRef.changes(connections),
              busy: companions.busy,
              after: IDLE_AFTER,
              busyAtMost: BUSY_AT_MOST,
            },
          })
          // The door last, on the port it had: the frame's origin stays, and what it keeps with it.
          const saved = (yield* gateFile.read.pipe(Effect.orElseSucceed(() => GATE_FILE.empty)))
            .port
          const door = yield* gates.open({
            upstream: paths.editorSocket,
            ...(saved === null ? {} : { port: saved }),
            cookies: CODE_SERVER_COOKIES,
          })
          yield* gateFile.update(() => ({ version: 1, port: door.port })).pipe(Effect.ignore)
          yield* Stream.runForEach(door.connections, (open) =>
            SubscriptionRef.set(connections, open),
          ).pipe(Effect.forkScoped)
          return { child, port: door.port, secret: door.secret }
        }).pipe(
          Scope.provide(scope),
          Effect.onError(() => Scope.close(scope, Exit.void)),
          Effect.catchTag("Refused", (refused) => fail(refused.message, detailOf(refused.message))),
        )
        const now: Running = { run: randomUUID(), scope, ...started }
        running = now
        yield* watch(now)
        yield* SubscriptionRef.set(state, { _tag: "Ready", since: Date.now(), run: now.run })
        return now
      })

      // What is on this machine, once at the start.
      yield* Effect.forkScoped(look)

      return BesideEditor.of({
        state: SubscriptionRef.changes(state).pipe(
          Stream.filter((beside): beside is Beside => beside !== undefined),
        ),
        look: Effect.fn("vscode.BesideEditor.look")(function* () {
          yield* look
        })(),
        open: Effect.fn("vscode.BesideEditor.open")(function* (folder) {
          const now = yield* starting.withPermit(start)
          return { port: now.port, path: framePathOf(now.secret, folder) }
        }),
        stop: Effect.fn("vscode.BesideEditor.stop")(function* () {
          yield* starting.withPermit(
            Effect.gen(function* () {
              const now = running
              if (now === null) return
              running = null
              yield* now.child.stop
              yield* Scope.close(now.scope, Exit.void)
              yield* SubscriptionRef.set(state, { _tag: "Stopped", at: Date.now(), idle: false })
            }),
          )
        })(),
      })
    }),
  )
}
