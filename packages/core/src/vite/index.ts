import { realpathSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import {
  build,
  createLogger,
  createServer,
  type InlineConfig,
  normalizePath,
  type Plugin,
  searchForWorkspaceRoot,
  type ViteDevServer,
} from "vite"
import { PROJECT_STATE_FOLDER, type ProjectDescriptor, SHARED_MODULES } from "../project/index.ts"
import { localOnly } from "./localOnly.ts"
import {
  chunkNameOf,
  chunkNames,
  devtoolsExportOf,
  isVendor,
  PLUGINS_MODULE,
  pluginsModuleOf,
  SOURCES_MARK,
  type WebParts,
  withSources,
} from "./pluginsModule.ts"

/**
 * The web build of a project: the shell's sources, built with the plugins the project lists.
 * Vite's root is the shell's folder, this package's `src/web`, and
 * nothing is written to the disk but the output: the plugins reach the shell through a virtual
 * module, and their classes through the shell's own stylesheet, transformed as it is read.
 */

/** Where a build goes, and what a served interface talks to. */
export interface WebOptions {
  /** Where the built interface is written: `buildWeb` needs it, and empties it first. */
  readonly outDir?: string
  /**
   * The server's port: `/rpc` is forwarded there. Without it nothing is forwarded, rather than a
   * default that could reach the Daive someone runs every day.
   */
  readonly serverPort?: number
  /** The port the interface is served on. Its caller found it free: no other one is tried. */
  readonly webPort?: number
  /**
   * The module of the sandbox's Devtools (`@daive/sandbox/web`, as the project resolves it): the
   * shell mounts its default export. Without it the interface holds none, as the real app's.
   */
  readonly devtools?: string
}

const require = createRequire(import.meta.url)

/**
 * The web shell's folder: this package's own `src/web`, wherever it is installed. Found from the
 * package's root, as this module runs from `src/vite` in the workspace and from `dist/vite` once
 * installed, while the shell is published as its sources.
 */
export const shellFolder = (): string => fileURLToPath(new URL("../../src/web", import.meta.url))

/**
 * The folder of the SDK's web pieces, as this package resolves them: their classes are the app's.
 * The SDK's components name their own folder in its stylesheet (`@source` in `theme.css`).
 */
const sdkWebFolder = (): string => dirname(require.resolve("@daive/sdk/web"))

const real = (path: string): string => normalizePath(realpathSync(path))

/** The plugins' parts the browser may load, each file by its real path, as Vite names a module. */
const webPartsOf = (project: ProjectDescriptor): ReadonlyArray<WebParts> =>
  project.plugins.map(({ id, entries }) => ({
    id,
    entries: {
      ...(entries.web === undefined ? {} : { web: real(entries.web) }),
      ...(entries.messages === undefined ? {} : { messages: real(entries.messages) }),
    },
  }))

/**
 * The folders whose classes the app shows: the SDK's web pieces, each plugin with a web side, and
 * the Devtools' when the interface is built with them.
 */
const sourceFolders = (
  project: ProjectDescriptor,
  devtools: string | undefined,
): ReadonlyArray<string> => [
  sdkWebFolder(),
  ...(devtools === undefined ? [] : [dirname(devtools)]),
  ...project.plugins
    .filter(({ entries }) => entries.web !== undefined)
    .map(({ directory }) => realpathSync(directory)),
]

const RESOLVED = `\0${PLUGINS_MODULE}`

/**
 * Serves `virtual:daive/plugins` and names the plugins' folders in the shell's stylesheet. A
 * stylesheet without its mark, or one the build never read, fails the build: the plugins' classes
 * would otherwise be left out without a word.
 */
const daivePlugins = (
  project: ProjectDescriptor,
  shell: string,
  devtools: string | undefined,
): Plugin => {
  const parts = webPartsOf(project)
  const stylesheet = normalizePath(join(shell, "index.css"))
  const folders = sourceFolders(project, devtools)
  let building = false
  let read = false
  return {
    name: "daive:plugins",
    enforce: "pre",
    configResolved(config) {
      building = config.command === "build"
    },
    resolveId(id) {
      return id === PLUGINS_MODULE ? RESOLVED : undefined
    },
    load(id) {
      return id === RESOLVED ? pluginsModuleOf(parts) + devtoolsExportOf(devtools) : undefined
    },
    transform(code, id) {
      if (normalizePath(id.split("?")[0] ?? id) !== stylesheet) return undefined
      read = true
      const written = withSources(code, stylesheet, folders)
      if (written === undefined) {
        return this.error(
          `${stylesheet} has no ${SOURCES_MARK} line: the classes of the plugins would be left out of the stylesheet.`,
        )
      }
      return { code: written, map: null }
    },
    buildEnd() {
      if (building && !read) {
        this.error(
          `The build never read ${stylesheet}: the classes of the plugins would be left out of the stylesheet.`,
        )
      }
    },
  }
}

/**
 * The core's and plugins' RPCs (`/rpc`): their WebSockets, and the page's check of its access
 * token (`ACCESS_CHECK_PATH`), a plain request, hence an `http` target.
 */
const rpcProxy = (port: number) => ({
  "/rpc": { target: `http://127.0.0.1:${port}`, ws: true },
})

/**
 * A websocket closed by its other end while the proxy was writing to it: a tab reloaded or closed,
 * or the server restarted. The web reconnects on its own, yet Vite would print a stack for each:
 * those are left out, every other error is still printed.
 */
const CLOSED_SOCKET = new Set(["EPIPE", "ECONNRESET"])

const quietLogger = () => {
  const logger = createLogger()
  const logError = logger.error
  logger.error = (message, options) => {
    const error = options?.error
    const code = error !== null && error !== undefined && "code" in error ? error.code : undefined
    if (message.includes("ws proxy") && typeof code === "string" && CLOSED_SOCKET.has(code)) return
    logError(message, options)
  }
  return logger
}

/** A package's files, wherever pnpm put them. */
const packages = (...names: ReadonlyArray<string>) =>
  new RegExp(`node_modules[\\\\/](?:${names.join("|")})[\\\\/]`)

/**
 * The libraries in chunks of their own, apart from the app's code: they change less often than it
 * does, load in parallel, and keep the entry under Vite's 500 kB warning. So does the catalog of
 * the icons an action's button may take, with their names and search words, whether the SDK is
 * sources (`src`) or installed (`dist`).
 */
const VENDOR_CHUNKS = [
  {
    name: "icon-catalog",
    test: /sdk[\\/](?:src|dist)[\\/]ui[\\/]primitives[\\/](?:actionIcons|iconMessages)\.[jt]s$/,
    priority: 25,
  },
  { name: "react", test: packages("react", "react-dom", "scheduler"), priority: 40 },
  // Vite's helper of the lazy imports: its own chunk, or it lands in the first lazy chunk that
  // uses it (the code editor's) and the entry loads that one too.
  { name: "preload", test: /vite[\\/]preload-helper/, priority: 50 },
  // The code editor, loaded only where a page shows one (`TsEditor`): never in the entry.
  {
    name: "monaco",
    test: packages("monaco-editor", "@vscode/[^/\\\\]+", "marked", "dompurify"),
    priority: 35,
  },
  { name: "effect", test: packages("effect", "@effect/[^/\\\\]+"), priority: 30 },
  {
    name: "radix",
    test: packages("radix-ui", "@radix-ui/[^/\\\\]+", "@floating-ui/[^/\\\\]+"),
    priority: 20,
  },
  { name: "icons", test: packages("lucide-react"), priority: 20 },
  { name: "vendor", test: isVendor, priority: 10 },
]

/** Vite's configuration for the web interface of `project`: what `buildWeb` and `serveWeb` run. */
export const daiveVite = (project: ProjectDescriptor, options: WebOptions = {}): InlineConfig => {
  const shell = shellFolder()
  const devtools = options.devtools === undefined ? undefined : real(options.devtools)
  // The Devtools are built into a file of their own too, named for what they are.
  const names = new Map([
    ...chunkNames(webPartsOf(project)),
    ...(devtools === undefined ? [] : [[devtools, "devtools"] as const]),
  ])
  const proxy = options.serverPort === undefined ? {} : rpcProxy(options.serverPort)
  return {
    root: shell,
    // The shell has no configuration of its own: this is the whole of it.
    configFile: false,
    // Before Tailwind's: it reads the stylesheet once the plugins' folders are named in it.
    plugins: [localOnly(), daivePlugins(project, shell, devtools), react(), tailwindcss()],
    customLogger: quietLogger(),
    resolve: {
      // A plugin's sources are outside the shell and resolve what they import from their own
      // folder: what holds state must still be one module for the app and for all of them.
      dedupe: [...SHARED_MODULES],
    },
    build: {
      ...(options.outDir === undefined ? {} : { outDir: options.outDir, emptyOutDir: true }),
      rolldownOptions: {
        output: {
          codeSplitting: { groups: VENDOR_CHUNKS },
          chunkFileNames: (chunk) => `assets/${chunkNameOf(names, chunk) ?? "[name]"}-[hash].js`,
        },
      },
    },
    server: {
      host: "127.0.0.1",
      ...(options.webPort === undefined ? {} : { port: options.webPort }),
      // Its caller found this port free: another one would leave the printed address wrong.
      strictPort: true,
      // Only Daive's own page reads what Vite serves (`localOnly`): no other origin is answered.
      cors: false,
      proxy,
      fs: {
        // A project's own plugins lie outside the shell's workspace: without their folders, Vite
        // answers 403 for their files.
        allow: [
          searchForWorkspaceRoot(shell),
          project.root,
          ...project.plugins.map(({ directory }) => realpathSync(directory)),
          ...(devtools === undefined ? [] : [dirname(devtools)]),
        ],
        // Vite's own list, and the project's state: a page of another local server must never
        // read it through `/@fs/`.
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem,key,p12,pfx,cer,der}",
          ".npmrc",
          ".yarnrc.yml",
          "**/.git/**",
          `**/${PROJECT_STATE_FOLDER}/**`,
        ],
      },
    },
  }
}

/** Builds the web interface of `project` into `outDir`, emptied first. */
export const buildWeb = async (
  project: ProjectDescriptor,
  options: WebOptions & { readonly outDir: string },
): Promise<void> => {
  await build(daiveVite(project, options))
}

/**
 * Builds the web interface of `project` into `outDir`, then again each time a source it is made of
 * changes: for a shell that is an installed package, which is built rather than served from its
 * sources. Resolves once the first build is written; a build that fails later is said and the last
 * good one stays. What is given back is closed by its caller.
 */
export const watchWeb = async (
  project: ProjectDescriptor,
  options: WebOptions & { readonly outDir: string },
): Promise<{ readonly close: () => Promise<void> }> => {
  const config = daiveVite(project, options)
  const watcher = await build({ ...config, build: { ...config.build, watch: {} } })
  if (!("on" in watcher)) return { close: async () => {} }
  await new Promise<void>((resolve, reject) => {
    watcher.on("event", (event) => {
      if (event.code === "END") resolve()
      else if (event.code === "ERROR") reject(event.error)
    })
  })
  return { close: () => watcher.close() }
}

/**
 * Serves the web interface of `project` from its sources, on `127.0.0.1` and `webPort`, in this
 * process: what is given back is closed by its caller.
 */
export const serveWeb = async (
  project: ProjectDescriptor,
  options: WebOptions & { readonly webPort: number },
): Promise<ViteDevServer> => {
  const server = await createServer(daiveVite(project, options))
  await server.listen()
  return server
}
