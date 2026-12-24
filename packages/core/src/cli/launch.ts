import { type ChildProcess, spawn } from "node:child_process"
import {
  existsSync,
  type FSWatcher,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  watch,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve, sep } from "node:path"
import { Writable } from "node:stream"
import { fileURLToPath } from "node:url"
import type { BridgeEntry, KeeperOrders, SetupOrders } from "../keeper/index.ts"
import { loadProject } from "../loadProject.ts"
import {
  type Batch,
  batchOf,
  bridgesOf,
  type Change,
  changeOf,
  isInstalled,
  type LocalPlugin,
  ownPluginsOf,
  PROJECT_CONFIG_FILE,
  PROJECT_STATE_FOLDER,
  type ProjectDescriptor,
  ProjectRefused,
  questionsOf,
} from "../project/index.ts"
import { buildWeb, serveWeb, shellFolder, watchWeb } from "../vite/index.ts"
import {
  ACCESS_PIPE_FD,
  ACCESS_PIPE_FLAG,
  accessLinkOf,
  makeRunToken,
  writeAccessFile,
} from "./access.ts"
import {
  type Asked,
  ENTRIES,
  entryUrlOf,
  KEEPER_ENTRY,
  KEEPER_SETUP_ENTRY,
  keeperEnv,
  SANDBOX_DEVTOOLS,
  type ServerVariables,
  sandboxServerEnv,
  serverEnv,
} from "./commands.ts"
import { hold, type Server, type ServerChannel, serverOf } from "./hold.ts"
import { offsetOf, PORTS, PortRefused, portOf, portsGiven } from "./ports.ts"
import {
  BUILT_FLAG,
  claimRunFile,
  firstStart,
  happenArgs,
  isAlive,
  launcherOwnedRefusal,
  restartOf,
  type SandboxStart,
  sandboxRunOf,
  startArgs,
} from "./sandboxRun.ts"

/**
 * What `daive` does: the server is a process of its own, started on an entry point the table
 * names (`commands.ts`) and told what to run by its variables; the run's access token goes over a
 * pipe (`startServer`), never its environment. The interface is Vite's, in this process. The token
 * reaches the person by the link printed here alone, never a run file.
 */

/** What this run chose, for tools that need to reach it; removed when it stops. */
export const RUN_FILE = ".daive-dev.json"
/** Where the sandbox of a project listens; removed when it stops. */
export const SANDBOX_FILE = ".daive-sandbox.json"

/** How long the sources must stay still before a watched server starts again: one save, one restart. */
const WATCH_SETTLE_MS = 300

/** Something the person asked that cannot be done, said in its own words: no stack follows. */
export class LaunchRefused extends Error {}

/** Where a run puts what it makes. */
export interface Launch {
  /** The folder the run files are written in (`RUN_FILE`, `SANDBOX_FILE`). */
  readonly runFiles: string
  /** Added to every base port (`PORTS`). */
  readonly offset: number
  /** The state root of `dev` and `start`. */
  readonly home: string
  /** Where the interface is built, when it is. */
  readonly webDist: string
}

const realOf = (path: string): string => (existsSync(path) ? realpathSync(path) : path)

/**
 * The places of a project. Its state is `<project>/.daive` unless `--home` or `DAIVE_HOME` names
 * another. Its interface is built under `node_modules`, as a tool's cache is: never in git, and
 * never in the state root, which the server checks before anything is made there.
 */
export const launchOf = (
  root: string,
  asked: Pick<Asked, "home">,
  env: Readonly<Record<string, string | undefined>>,
): Launch => ({
  runFiles: root,
  offset: offsetOf(realOf(root)),
  home: resolve(asked.home ?? env.DAIVE_HOME ?? join(root, PROJECT_STATE_FOLDER)),
  webDist: join(root, "node_modules", ".daive", "web"),
})

/** The project's folder: the one named, else the nearest from `from` up that holds a config. */
export const projectFolder = (given: string | null, from: string): string => {
  if (given !== null) return resolve(from, given)
  for (let folder = resolve(from); ; folder = dirname(folder)) {
    if (existsSync(join(folder, PROJECT_CONFIG_FILE))) return folder
    if (dirname(folder) === folder) {
      throw new LaunchRefused(
        `No ${PROJECT_CONFIG_FILE} from ${from} up: run daive in a project, or name one (--project).`,
      )
    }
  }
}

/**
 * The real entry point: this package's own file, run as a process, never imported; built like
 * this one, so that an installed package (only `dist/**\/*.js`) finds it too.
 */
const mainFile = (): string => fileURLToPath(entryUrlOf(ENTRIES.main, import.meta.url))

/**
 * A module of the sandbox (its entry point, its Devtools), as the project finds it:
 * `@daive/sandbox` is a dependency of the project that runs one. Refused, with what to do, when
 * the project has none.
 */
const sandboxModule = (root: string, specifier: string): string => {
  try {
    return createRequire(join(root, "package.json")).resolve(specifier)
  } catch {
    throw new LaunchRefused(
      `daive sandbox needs @daive/sandbox, which ${root} does not have: add it to the "devDependencies" of ${join(root, "package.json")}, then install.`,
    )
  }
}

const readText = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return null
  }
}

/**
 * Writes the run file of the sandbox this process starts, refused while another sandbox of the
 * project runs: they would share it (`claimRunFile`). Removed when this process ends, if still
 * its own.
 */
const claimSandboxFile = (file: string, content: string) => {
  const refusal = claimRunFile(file, content, process.pid, isAlive)
  if (refusal !== null) throw new LaunchRefused(refusal)
  process.on("exit", () => {
    if (sandboxRunOf(readText(file))?.pid === process.pid) rmSync(file, { force: true })
  })
}

const finished = (child: ChildProcess): Promise<number> =>
  new Promise((done) => child.on("exit", (code) => done(code ?? 1)))

/** Where the keeper of a run listens. */
export interface KeeperAddress {
  readonly port: number
  readonly key: string
}

/** How long a keeper that stopped waits before it starts again. */
const KEEPER_AGAIN_MS = 1_000

/**
 * Starts the keeper of a run, the one process that holds my secrets, and starts it again, locked,
 * when it stops by itself: only I open it. Nothing opens its debugger while it runs
 * (`--disable-sigusr1`), its orders go over a pipe, and it stops with this process, whose end of
 * its standard input closes. Its own code is loaded once: a change of its sources waits for the
 * next run. `null` when it does not start: Daive then runs without any secret, and says so.
 */
const keep = async (
  orders: Omit<KeeperOrders, "key">,
): Promise<(KeeperAddress & { readonly close: () => void }) | null> => {
  const key = makeRunToken()
  const file = fileURLToPath(entryUrlOf(KEEPER_ENTRY, import.meta.url))
  let current: ChildProcess | null = null
  let again: NodeJS.Timeout | null = null
  let closed = false
  const start = (): Promise<boolean> =>
    new Promise((settled) => {
      const child = spawn(process.execPath, ["--disable-sigusr1", file], {
        stdio: ["pipe", "pipe", "inherit", "pipe"],
        env: keeperEnv(process.env),
      })
      current = child
      let ready = false
      child.stdout?.on("data", (said: Buffer) => {
        if (ready || !said.toString("utf8").includes("ready")) return
        ready = true
        settled(true)
      })
      child.stdin?.on("error", () => {})
      const pipe = child.stdio[ACCESS_PIPE_FD]
      if (pipe instanceof Writable) {
        pipe.on("error", () => {})
        pipe.end(JSON.stringify({ ...orders, key } satisfies KeeperOrders))
      }
      child.on("exit", () => {
        if (closed) return settled(false)
        if (!ready) {
          console.error("\nThe vault could not start: nothing that needs a secret will work.\n")
          return settled(false)
        }
        console.error("\nThe vault stopped by itself. It starts again, locked: unlock it.\n")
        again = setTimeout(() => void start(), KEEPER_AGAIN_MS)
      })
    })
  if (!(await start())) return null
  return {
    port: orders.port,
    key,
    close: () => {
      closed = true
      if (again !== null) clearTimeout(again)
      current?.kill("SIGTERM")
    },
  }
}

/** How a server of a run is started. */
export interface ServerStart {
  /** The module the server runs, then its arguments: `ACCESS_PIPE_FLAG` is added after them. */
  readonly args: ReadonlyArray<string>
  /** A sandbox's server keeps less of the command's environment (`sandboxServerEnv`). */
  readonly sandbox: boolean
  /** The command's environment. */
  readonly ambient: Readonly<Record<string, string | undefined>>
  /** What the command says of the server it starts. */
  readonly said: ServerVariables
  /** The run's access token. */
  readonly token: string
  /** Where the keeper of the run listens, and what the server proves itself with; none in a sandbox. */
  readonly keeper: KeeperAddress | null
  /**
   * Whether the run watches the server's sources (`dev`, `sandbox --watch`): it opens Node's IPC
   * channel to it, the fifth of its stdio, over which it asks for a plugin to be reloaded. Never
   * under `start`.
   */
  readonly ipc: boolean
}

/**
 * Starts a server of the run: its environment carries no token (nor the keeper's key), which goes
 * over a pipe of its own
 * (the fourth of its stdio, `ACCESS_PIPE_FD`), written once, then closed. The environment a process
 * starts with stays readable by any process of the same user (`ps eww`), whatever the process
 * deletes from it later; a pipe is read once, by the server alone. Each server of a run (a restart,
 * a reload) is written the same token.
 */
export const startServer = (start: ServerStart): ChildProcess => {
  const child = spawn(process.execPath, [...start.args, ACCESS_PIPE_FLAG], {
    // The fourth stays the token's pipe (`ACCESS_PIPE_FD`). Node names the channel in the
    // server's environment (`NODE_CHANNEL_FD`) and takes it out once opened; no allow-list of
    // `ChildEnv` keeps it either: it reaches none of the server's children.
    stdio: start.ipc
      ? ["inherit", "inherit", "inherit", "pipe", "ipc"]
      : ["inherit", "inherit", "inherit", "pipe"],
    env: start.sandbox
      ? sandboxServerEnv(start.ambient, start.said)
      : serverEnv(start.ambient, start.said),
  })
  const pipe = child.stdio[ACCESS_PIPE_FD]
  if (pipe instanceof Writable) {
    // A server that stopped at once closed its end: it got nothing, and the run sees it stop.
    pipe.on("error", () => {})
    const { keeper } = start
    pipe.end(keeper === null ? start.token : `${start.token}\n${keeper.port} ${keeper.key}`)
  } else {
    // Without its pipe, the server would make a token of its own that the link printed cannot open.
    child.kill("SIGTERM")
  }
  return child
}

/** The IPC channel of `child`, when the run opened one. */
const channelOf = (child: ChildProcess): ServerChannel | null =>
  typeof child.send === "function" && child.connected
    ? {
        send: (message, failed) => {
          try {
            child.send(message, (error) => {
              if (error !== null && error !== undefined) failed()
            })
          } catch {
            failed()
          }
        },
        onMessage: (listener) => {
          child.on("message", listener)
        },
      }
    : null

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const said = (mode: string, lines: ReadonlyArray<string>) =>
  console.log(`\nDaive (${mode}): ${lines.join("\n  ")}\n`)

/**
 * The folders of the server's own sources, when they are someone's rather than installed: the
 * core's and the SDK's. Empty for an installed `daive`.
 */
const serverSources = (): ReadonlyArray<string> => {
  const core = realpathSync(fileURLToPath(new URL("../", import.meta.url)))
  if (isInstalled(core)) return []
  try {
    // `@daive/sdk/contracts` is `<sdk>/src/contracts/index.ts`: its folder's parent is the sources.
    const contracts = createRequire(import.meta.url).resolve("@daive/sdk/contracts")
    return [core, realpathSync(dirname(dirname(contracts)))]
  } catch {
    return [core]
  }
}

/** A folder a watched server starts again for, with or without its subfolders. */
interface Watched {
  readonly folder: string
  readonly recursive: boolean
}

/**
 * The folders a watched sandbox of `project` starts again for: its folder, and each plugin it
 * lists that lies outside it and is not installed. A sandbox writes nothing in the project.
 */
const sandboxWatchedOf = (project: ProjectDescriptor): ReadonlyArray<Watched> => {
  const root = realpathSync(project.root)
  return [
    root,
    ...ownPluginsOf(project)
      .map(({ directory }) => directory)
      .filter((folder) => !`${folder}${sep}`.startsWith(`${root}${sep}`)),
  ].map((folder) => ({ folder, recursive: true }))
}

/**
 * What `dev` starts its server again for: the files at the top of the project (its config), each
 * plugin it lists that is not installed, and the server's own sources when they are someone's.
 * Never the rest of the project, where the app itself writes what the person makes with a plugin
 * (`<project>/<plugin id>/`): a save would start the server again.
 */
const devWatchedOf = (project: ProjectDescriptor): ReadonlyArray<Watched> => [
  { folder: realpathSync(project.root), recursive: false },
  ...[...ownPluginsOf(project).map(({ directory }) => directory), ...serverSources()].map(
    (folder) => ({ folder, recursive: true }),
  ),
]

/**
 * Tells `changed` what a save made of the sources of `watched`: every path seen while the sources
 * stay still (`WATCH_SETTLE_MS`) goes through `changeOf`, the whole through `batchOf`, so a
 * `git checkout` is one batch. Nothing is told for a batch that changes nothing. Gives what stops
 * the watching.
 */
const watchSources = (
  watched: ReadonlyArray<Watched>,
  plugins: ReadonlyArray<LocalPlugin>,
  mode: "dev" | "sandbox",
  changed: (batch: Batch) => void,
): (() => void) => {
  let timer: NodeJS.Timeout | null = null
  let seen: Array<Change> = []
  const watchers: Array<FSWatcher> = watched.map(({ folder, recursive }) =>
    watch(folder, { recursive }, (_event, file) => {
      if (file === null) return
      const change = changeOf(folder, file, plugins, mode)
      if (change._tag === "None") return
      seen.push(change)
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        const batch = batchOf(seen)
        seen = []
        if (batch._tag !== "None") changed(batch)
      }, WATCH_SETTLE_MS)
    }),
  )
  return () => {
    if (timer !== null) clearTimeout(timer)
    for (const watcher of watchers) watcher.close()
  }
}

/** `daive dev` and `daive start`: the real app, on the project's state. */
const real = async (
  mode: "dev" | "start",
  root: string,
  launch: Launch,
  port: string | null,
): Promise<number> => {
  const project = await loadProject(root)
  const env = process.env
  // A shell that is someone's sources is served as it is, with Vite's HMR; an installed one is
  // built, again as the project's plugins change, and served by the server.
  const built = mode === "start" || isInstalled(realpathSync(shellFolder()))
  // `--port` is the port of the address I open: the server's, but where Vite serves the interface.
  const { server: serverGiven, web: webGiven } = portsGiven(port, built, env)
  const serverPort = await portOf(serverGiven, PORTS.server, launch.offset)
  const webPort = built ? serverPort : await portOf(webGiven, PORTS.web, launch.offset)
  const watching =
    mode === "start" ? null : built ? await watchWeb(project, { outDir: launch.webDist }) : null
  if (mode === "start") await buildWeb(project, { outDir: launch.webDist })
  // One for the run: `dev` starts its server again as its sources change, the page stays in.
  const token = makeRunToken()
  const vaultPort = await portOf(env.DAIVE_VAULT_PORT, PORTS.vault, launch.offset)
  const bridges: ReadonlyArray<BridgeEntry> = bridgesOf(project.plugins)
  const keeper = await keep({ home: launch.home, port: vaultPort, bridges })
  const variables: ServerVariables = {
    DAIVE_PROJECT: project.root,
    DAIVE_HOME: launch.home,
    DAIVE_SERVER_PORT: String(serverPort),
    ...(built ? { DAIVE_WEB_DIST: launch.webDist } : { DAIVE_WEB_PORT: String(webPort) }),
  }

  // `dev` starts its server again itself, rather than with `node --watch`, whose new process
  // would not get the pipe the token comes on.
  const serve = (): Server => {
    const child = startServer({
      args: [mainFile()],
      sandbox: false,
      ambient: env,
      said: variables,
      token,
      keeper,
      ipc: mode === "dev",
    })
    return serverOf(child, serve, undefined, channelOf(child))
  }
  // `dev` outlives a server that fails while I edit: the next save starts it again, or reloads
  // the plugin it changed.
  const run = hold(serve(), {
    watching: mode === "dev",
    what: "The server",
    named: `Daive (${mode})`,
  })
  if (watching !== null) run.closing(watching.close)
  if (keeper !== null) run.closing(keeper.close)
  if (mode === "dev")
    run.closing(watchSources(devWatchedOf(project), ownPluginsOf(project), "dev", run.batch))

  const url = `http://localhost:${webPort}`
  const runFile = join(launch.runFiles, RUN_FILE)
  writeFileSync(
    runFile,
    `${JSON.stringify({ mode, url, serverPort, webPort, home: launch.home, pid: process.pid }, null, 2)}\n`,
  )
  process.on("exit", () => rmSync(runFile, { force: true }))
  said(mode, [
    `open ${accessLinkOf(url, token)}`,
    `server 127.0.0.1:${serverPort}${built ? "" : `, web 127.0.0.1:${webPort}`}`,
    ...(keeper === null ? [] : [`vault http://127.0.0.1:${vaultPort}`]),
    `data ${launch.home}`,
  ])

  if (!built) {
    // After the server is started and the run is written down: a port taken since it was found
    // free stops the whole run with what was wrong.
    try {
      const web = await serveWeb(project, { serverPort, webPort })
      run.closing(() => web.close())
    } catch (error) {
      run.fail(messageOf(error))
    }
  }
  return run.code
}

/**
 * `daive sandbox`: the project on a home of its own, never the real Claude Code. One at a time for
 * a project. Its Devtools may ask it to start again on a new home with another seed: it exits with
 * `RESTART_EXIT_CODE` once it wrote the seed in its restart file, and is started again on the same
 * ports.
 */
const sandbox = async (root: string, launch: Launch, given: ReadonlyArray<string>) => {
  const owned = launcherOwnedRefusal(given)
  if (owned !== null) throw new LaunchRefused(owned)
  const project = await loadProject(root)
  // Before anything is started or made: a project without the sandbox's package stops here.
  const entry = sandboxModule(root, ENTRIES.sandbox)
  const devtools = sandboxModule(root, SANDBOX_DEVTOOLS)
  const env = process.env
  const watching = given.includes("--watch")
  const keeping = given.includes("--keep")
  const serverPort = await portOf(env.DAIVE_SANDBOX_SERVER_PORT, PORTS.sandboxServer, launch.offset)
  // Its interface built for production and served by its server: always for an installed shell,
  // and on `--built` in this repository, whose shell Vite serves in development otherwise (React
  // in development would falsify every measure of the tab "Speed").
  const built = given.includes(BUILT_FLAG) || isInstalled(realpathSync(shellFolder()))
  const webPort = built
    ? serverPort
    : await portOf(env.DAIVE_SANDBOX_WEB_PORT, PORTS.sandboxWeb, launch.offset)

  const vaultPort = await portOf(env.DAIVE_SANDBOX_VAULT_PORT, PORTS.sandboxVault, launch.offset)
  const runFile = join(launch.runFiles, SANDBOX_FILE)
  const webUrl = `http://localhost:${webPort}`
  // Where a restart writes its seed, and the run's token is kept for `daive happen`: a folder of
  // this run's own, as the sandbox's home is not.
  const restartFolder = mkdtempSync(join(tmpdir(), "daive-sandbox-run-"))
  const token = makeRunToken()
  const accessFile = writeAccessFile(restartFolder, token)
  try {
    claimSandboxFile(
      runFile,
      `${JSON.stringify({ url: `http://localhost:${serverPort}`, webUrl, serverPort, webPort, accessFile, pid: process.pid }, null, 2)}\n`,
    )
  } catch (error) {
    rmSync(restartFolder, { recursive: true, force: true })
    throw error
  }

  /** The homes this run made in the temporary folder: removed when it stops, unless `--keep`. */
  const madeHomes: Array<string> = []
  const freshHome = () => {
    const made = mkdtempSync(join(tmpdir(), "daive-sandbox-"))
    madeHomes.push(made)
    return made
  }
  const restartFile = join(restartFolder, "restart.json")
  // The sandbox's interface is built apart from the project's own: both may run at once.
  const webDist = built ? mkdtempSync(join(tmpdir(), "daive-sandbox-web-")) : null
  process.on("exit", () => {
    rmSync(restartFolder, { recursive: true, force: true })
    if (webDist !== null) rmSync(webDist, { recursive: true, force: true })
    if (!keeping) for (const home of madeHomes) rmSync(home, { recursive: true, force: true })
  })
  const interfaceBuild =
    webDist === null ? null : await watchWeb(project, { outDir: webDist, devtools })

  /**
   * The sandbox's server for `start`: started again as it was when `--watch` stops it, or once it
   * failed and a source changed, and on a new home with the seed it asks for when it exits to
   * restart.
   */
  const serve = (start: SandboxStart): Server => {
    rmSync(restartFile, { force: true })
    const child = startServer({
      args: [
        entry,
        "--port",
        String(serverPort),
        ...(webDist === null ? ["--web-port", String(webPort)] : ["--web-dist", webDist]),
        "--vault-port",
        String(vaultPort),
        "--restart-file",
        restartFile,
        ...startArgs(start),
      ],
      sandbox: true,
      ambient: env,
      said: { DAIVE_PROJECT: project.root },
      token,
      keeper: null,
      ipc: watching,
    })
    return serverOf(
      child,
      (after) => {
        if (after._tag === "Reload") return serve(start)
        console.log(`\nThe sandbox starts again on a new home, seed ${after.seed}.\n`)
        // A watched sandbox keeps its home across its reloads: it gets one of this run's.
        return serve(restartOf(start, after.seed, watching ? freshHome() : null))
      },
      () => {
        const restart = readText(restartFile)
        rmSync(restartFile, { force: true })
        return restart
      },
      channelOf(child),
    )
  }

  // A watched sandbox keeps its home across its restarts: one given no home gets one for its run.
  const first = firstStart(given)
  const run = hold(
    serve(watching && first.home === null ? { ...first, home: freshHome(), made: true } : first),
    { watching, what: "The sandbox's server", named: "Daive (sandbox)" },
  )
  if (interfaceBuild !== null) run.closing(interfaceBuild.close)
  if (watching)
    run.closing(
      watchSources(sandboxWatchedOf(project), ownPluginsOf(project), "sandbox", run.batch),
    )

  said("sandbox", [
    `open ${accessLinkOf(webUrl, token)}`,
    `server 127.0.0.1:${serverPort}${built ? "" : `, web 127.0.0.1:${webPort}`}`,
  ])

  if (!built) {
    try {
      const web = await serveWeb(project, { serverPort, webPort, devtools })
      run.closing(() => web.close())
    } catch (error) {
      run.fail(messageOf(error))
    }
  }
  return run.code
}

/**
 * `daive happen <cue>`: the sandbox's entry sends the cue to the sandbox the project runs, unless
 * the person names another; its output and its code are its own.
 */
const happen = (root: string, launch: Launch, rest: ReadonlyArray<string>): Promise<number> =>
  finished(
    spawn(
      process.execPath,
      [
        sandboxModule(root, ENTRIES.sandbox),
        ...happenArgs(rest, join(launch.runFiles, SANDBOX_FILE)),
      ],
      { stdio: "inherit", env: sandboxServerEnv(process.env, { DAIVE_PROJECT: root }) },
    ),
  )

/**
 * `daive setup`: what the program that installs a project (`daive new`) talks to, one JSON value a
 * line. `questions` says what the plugins ask, whose code it loads. `secrets` starts the keeper of
 * the installation, a process of its own, which alone reads the standard input: what I type for the
 * vault reaches no process that loaded a plugin's server side.
 */
const setup = async (root: string, launch: Launch, step: string | undefined): Promise<number> => {
  const project = await loadProject(root)
  if (step === "questions") {
    console.log(JSON.stringify({ plugins: await questionsOf(project.plugins) }))
    return 0
  }
  const file = fileURLToPath(entryUrlOf(KEEPER_SETUP_ENTRY, import.meta.url))
  const child = spawn(process.execPath, ["--disable-sigusr1", file], {
    stdio: ["inherit", "inherit", "inherit", "pipe"],
    env: keeperEnv(process.env),
  })
  const pipe = child.stdio[ACCESS_PIPE_FD]
  if (pipe instanceof Writable) {
    pipe.on("error", () => {})
    const orders: SetupOrders = { home: launch.home, bridges: bridgesOf(project.plugins) }
    pipe.end(JSON.stringify(orders))
  }
  return finished(child)
}

/** Runs what was asked, until it ends: the code to exit with. What cannot be done is said, and gives 1. */
export const run = async (asked: Asked): Promise<number> => {
  try {
    const root = projectFolder(asked.project, process.cwd())
    const launch = launchOf(root, asked, process.env)
    switch (asked.command) {
      case "dev":
      case "start":
        return await real(asked.command, root, launch, asked.port)
      case "build": {
        await buildWeb(await loadProject(root), { outDir: launch.webDist })
        console.log(`\nThe interface of ${root} is built in ${launch.webDist}.\n`)
        return 0
      }
      case "setup":
        return await setup(root, launch, asked.rest[0])
      case "sandbox":
        return await sandbox(root, launch, asked.rest)
      case "happen":
        return await happen(root, launch, asked.rest)
    }
  } catch (error) {
    if (
      error instanceof LaunchRefused ||
      error instanceof ProjectRefused ||
      error instanceof PortRefused
    ) {
      console.error(error.message)
      return 1
    }
    throw error
  }
}
