/**
 * A plugin's server side never listens on a port of its own. A port of `127.0.0.1` is reached by
 * every page of the person's browser and every process of the machine: what a plugin serves there
 * would be open to a page of any site (a DNS rebinding, a form that posts) and to a cookie of
 * `localhost`, which a browser sends to every port. So a local service of a plugin listens on a
 * Unix socket, and a page reaches it through a door the SDK gives (`LoopbackGate`), which lets
 * through only its secret path, its own origin and the cookies the plugin admits. A Unix socket
 * stays the plugin's own, as the scripts' calls come over one (`ToolSocket`).
 *
 * The rule reads the text of a plugin's `src/server/**`: every `.listen(…)` must name a Unix
 * socket, by a path, and nothing serves through `NodeHttpServer`, whose layers listen on a port.
 * A socket is named as one: a string that is a path, an object with a `path` and no `port`, or a
 * name that says so (`socketPath`, `…Socket`, `…Sock`, `…Path`, `…Pipe`). Anything else (a
 * number, a `port`, nothing at all, which is a port the system gives) is a port. Like the other
 * rules, it keeps an honest mistake out, not a plugin written to get around it: the runtime
 * (`src/runtime/`), a program the plugin starts, and the sandbox entry's fake services are not
 * its server and are not read.
 *
 * Nor does a plugin hold a connection to its service by itself: it declares a channel
 * (`Store.channel`), which the core opens, opens again and shows, through the constructor its layer
 * is given (`Socket.WebSocketConstructor`), which opens to a `wss:` address alone. So no source of
 * a plugin, but its sandbox entry, takes the global `WebSocket` nor a constructor made from it. One
 * file is let through by its name (`LOCAL_SOCKET`): Browser reads the pictures of a browser that it
 * starts itself, on this machine, which is no service and speaks no `wss:`. It opens to
 * `127.0.0.1` alone, or it is refused as any other.
 */

import type { Judged } from "./idle.ts"
import { PLUGIN_PLACES } from "./layout.ts"
import { callsOf, codeOf, lex, matchesGlob, type Source } from "./scan.ts"

/** The sources of a plugin that run in the server. */
export const SERVER_PLACES = `${PLUGIN_PLACES}/src/server/**`

/** The listen of the repository that the exception for a Unix socket is for. */
export const TOOL_SOCKET = "plugins/scripts/src/server/adapters/ToolSocket.ts"

/** The one file that opens a WebSocket by itself, to a program of its plugin on `127.0.0.1`. */
export const LOCAL_SOCKET = "plugins/browser/src/server/adapters/PageFeed.ts"

export const LISTEN_MESSAGE =
  "a plugin listens on a Unix socket alone: a local service on a port goes through LoopbackGate"
export const SERVER_MESSAGE =
  "NodeHttpServer listens on a port: a plugin's local service listens on a Unix socket, behind LoopbackGate"

/** A plugin's sources, its sandbox entry's apart: a fake service stands for one of the outside. */
const PLUGIN_SOURCES = `${PLUGIN_PLACES}/src/**`
const SANDBOX_PLACES = `${PLUGIN_PLACES}/src/sandbox/**`

export const SOCKET_MESSAGE =
  "a plugin opens no WebSocket by itself: it declares a channel (Store.channel) and uses the constructor of its layer"

/** The global `WebSocket`, or a layer that gives it: never a type nor `Socket.makeWebSocket`. */
const OWN_SOCKET =
  /\bnew\s+WebSocket\b|\bglobalThis\s*\.\s*WebSocket\b|\blayerWebSocketConstructor\w*/g

/** A test next to the code: the app never loads it. */
const TEST_FILE = /\.test\.tsx?$/

/** Whether a file is one the rule judges. */
export const isJudgedForListens = (path: string): boolean =>
  matchesGlob(path, SERVER_PLACES) && !TEST_FILE.test(path)

/** The first argument of a call's code: up to its first comma at the top level. */
const firstArgument = (args: string): string => {
  let depth = 0
  for (let i = 0; i < args.length; i++) {
    const c = args[i]
    if (c === "(" || c === "[" || c === "{") depth++
    else if (c === ")" || c === "]" || c === "}") depth--
    else if (c === "," && depth === 0) return args.slice(0, i).trim()
  }
  return args.trim()
}

/** The keys at the top level of an object literal's code (`{ path: p, port }` gives both). */
const topKeysOf = (object: string): ReadonlyArray<string> => {
  let depth = 0
  let top = ""
  for (const c of object.slice(1, -1)) {
    if (c === "(" || c === "[" || c === "{") depth++
    else if (c === ")" || c === "]" || c === "}") depth--
    else if (depth === 0) top += c
  }
  return top
    .split(",")
    .map((entry) => /^\s*(?:\.\.\.)?([A-Za-z_$][\w$]*)/.exec(entry)?.[1] ?? "")
    .filter((key) => key !== "")
}

/** A name that says it holds a socket's path. */
const SOCKET_NAME = /(?:socket|sock|path|pipe)$/i

/**
 * Whether the first argument of a `listen` names a Unix socket: a string or a template that is a path,
 * an object with a `path` and no `port`, or a name (its last member) that says so.
 */
export const namesASocket = (
  argument: string,
  literals: ReadonlyArray<{ readonly value: string }>,
): boolean => {
  // A string, or a template whose text holds a `/` (`${folder}/editor.sock`).
  if (/^[\s"#\d+().\w$]*$/.test(argument) && argument.startsWith('"#')) {
    return [...argument.matchAll(/"#(\d+)"/g)].some((match) =>
      (literals[Number(match[1])]?.value ?? "").includes("/"),
    )
  }
  if (argument.startsWith("{")) {
    const keys = topKeysOf(argument)
    return keys.includes("path") && !keys.includes("port")
  }
  const name = /([A-Za-z_$][\w$]*)\s*$/.exec(argument)?.[1]
  return name !== undefined && /^[\w$.?!\s]+$/.test(argument) && SOCKET_NAME.test(name)
}

export interface ListenViolation {
  readonly path: string
  readonly line: number
  readonly message: string
}

/** Every listen on a port in a plugin's server side, against the rule. */
export const listenViolations = (sources: ReadonlyArray<Source>): ReadonlyArray<ListenViolation> =>
  sources
    .filter((source) => isJudgedForListens(source.path))
    .flatMap(({ path, text }) => {
      const { literals } = lex(text)
      const found: ListenViolation[] = []
      for (const call of callsOf(text, /\.\s*listen\b/)) {
        if (call.args === undefined || !namesASocket(firstArgument(call.args), literals)) {
          found.push({ path, line: call.line, message: LISTEN_MESSAGE })
        }
      }
      for (const call of callsOf(text, /\bNodeHttpServer\s*\.\s*layer\w*/)) {
        found.push({ path, line: call.line, message: SERVER_MESSAGE })
      }
      return found.toSorted((a, b) => a.line - b.line)
    })

/** Whether a file is one where a plugin may not open a WebSocket by itself. */
const isJudgedForSockets = (path: string): boolean =>
  matchesGlob(path, PLUGIN_SOURCES) && !matchesGlob(path, SANDBOX_PLACES) && !TEST_FILE.test(path)

/** Whether the source is `LOCAL_SOCKET`, every address of a WebSocket in it on `127.0.0.1`. */
const opensHereAlone = ({ path, text }: Source): boolean => {
  if (path !== LOCAL_SOCKET) return false
  const addresses = lex(text).literals.filter(({ value }) => /\bwss?:/i.test(value))
  return addresses.length > 0 && addresses.every(({ value }) => value.startsWith("ws://127.0.0.1:"))
}

/** How many WebSockets the code of `text` opens by itself. */
const socketsIn = (text: string): number => [...codeOf(text).matchAll(OWN_SOCKET)].length

/** Every WebSocket a plugin opens by itself, against the rule. */
export const socketViolations = (sources: ReadonlyArray<Source>): ReadonlyArray<ListenViolation> =>
  sources
    .filter((source) => isJudgedForSockets(source.path) && !opensHereAlone(source))
    .flatMap(({ path, text }) => {
      const code = codeOf(text)
      return [...code.matchAll(OWN_SOCKET)].map((match) => ({
        path,
        line: code.slice(0, match.index).split("\n").length,
        message: SOCKET_MESSAGE,
      }))
    })

/** How many listens of a source the rule judged (and let through, or not). */
export const listensIn = (text: string): number => callsOf(text, /\.\s*listen\b/).length

/**
 * What the rule judged (`idle.ts`): the server sides of the plugins of the repository, and what its
 * exceptions are for (a listen on a Unix socket, a WebSocket to this machine), which must still be
 * there to be let through.
 */
export const listensJudged = (sources: ReadonlyArray<Source>): ReadonlyArray<Judged> => [
  {
    rule: `listens: ${SERVER_PLACES}`,
    count: sources.filter((source) => isJudgedForListens(source.path)).length,
  },
  {
    rule: `a WebSocket of its own: ${PLUGIN_SOURCES}`,
    count: sources.filter((source) => isJudgedForSockets(source.path)).length,
  },
  {
    rule: `listens, a Unix socket: ${TOOL_SOCKET}`,
    count: sources
      .filter((source) => source.path === TOOL_SOCKET)
      .reduce((sum, source) => sum + listensIn(source.text), 0),
  },
  {
    rule: `a WebSocket to this machine: ${LOCAL_SOCKET}`,
    count: sources
      .filter((source) => source.path === LOCAL_SOCKET)
      .reduce((sum, source) => sum + socketsIn(source.text), 0),
  },
]
