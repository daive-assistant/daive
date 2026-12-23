/// <reference types="node" />

/**
 * The runtime of a script: what runs in the process the scripts plugin starts for a person's
 * script, never in the server. Node alone and this folder (test/architecture/imports.rules.ts); it
 * may read its own environment, which `ChildEnv` built, and start processes
 * (test/architecture/spawns.rules.ts). The server never imports it: it names `core.ts` by its URL.
 *
 * This file is the way to Daive: a call goes through the Unix socket `$DAIVE_TOOLS` of the
 * execution, as one HTTP `POST /call` whose body is `{ tool, args }`; the server answers
 * `{ ok: true, value }` or `{ ok: false, error }`, `error` being an English sentence. A call that
 * waits on Daive (a confirmation, a run to end, Claude's answer) is held open until it is answered:
 * nothing here polls or cuts it.
 *
 * The calls `daive:core` makes (`core.ts`), then the one of the plugins' functions
 * (`functions.ts`), and what each one's `args` are:
 *
 * | tool | args | value |
 * |---|---|---|
 * | `core.notify` | `{ title, body?, level?, href? }` | nothing |
 * | `core.record_event` | `{ name, inputs }` | nothing, once it is recorded |
 * | `core.actions` | `{}` | `ActionInfo[]` |
 * | `core.launch` | `{ action: { kind, name }, targets, inputs }` or `{ script, targets, inputs }` | `RunInfo` |
 * | `core.run` | `{ id }` | `RunInfo` |
 * | `core.run_wait` | `{ id, timeout }` (seconds) | `RunInfo`, once it ended |
 * | `core.kinds` | `{}` | `TargetKind[]` |
 * | `core.targets` | `{ kind, view?, filter?, stage?, limit? }` | `Target[]` |
 * | `core.target` | `{ reference, kind?, id? }` | `Target` or `null` |
 * | `core.state_get` | `{ key }` | `{ value }`, or `null` when nothing is kept |
 * | `core.state_set` | `{ key, value }` | nothing |
 * | `core.state_delete` | `{ key }` | nothing |
 * | `core.state_all` | `{}` | the values by key |
 * | `core.ask` | `{ prompt, timeout, model?, effort?, schema? }` | the text, or the checked JSON value with `schema` |
 * | `core.stores` | `{}` | `StoreInfo[]` |
 * | `core.store_get` | `{ kind, id }` | `StoreRow` or `null` |
 * | `core.store_rows` | `{ kind, where?, source?, limit? }` | `StoreRow[]` |
 * | `core.store_count` | the same | how many |
 * | `core.store_refresh` | `{ source }` | nothing, once it was read |
 * | `core.secret_fetch` | `{ method, url, headers, body }` (`body` in base64, or `null`) | `{ status, headers, body }` |
 * | `@function` | `{ id, target, input }` (`target` a reference, or `null` for the run's own) | the function's outputs |
 *
 * `targets` are references (`team/api!42`), never objects. The generated modules (`daive:actions`,
 * `daive:<plugin>`) call `daive:core` and `functions.ts`, never this file.
 */

import { request } from "node:http"

/** What a call failed with: its message is Daive's, in English. */
export class ScriptToolError extends Error {
  /** The call, `core.<name>` or `@function`. */
  readonly tool: string
  constructor(tool: string, message: string) {
    super(message)
    this.name = "ScriptToolError"
    this.tool = tool
  }
}

/** The path the server answers calls on, on the socket. */
export const TOOLS_PATH = "/call"

/** What the server answers a call with. */
export type ToolAnswer =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string }

/** The socket of the execution, or `null` outside Daive. */
const socket = (): string | null => {
  const found = process.env.DAIVE_TOOLS
  return found === undefined || found === "" ? null : found
}

/** `text` read as a `ToolAnswer`, or `null` when it is not one. */
const answerOf = (text: string): ToolAnswer | null => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof parsed !== "object" || parsed === null) return null
  const found = parsed as {
    readonly ok?: unknown
    readonly value?: unknown
    readonly error?: unknown
  }
  if (found.ok === true) return { ok: true, value: found.value ?? null }
  if (found.ok === false && typeof found.error === "string")
    return { ok: false, error: found.error }
  return null
}

/**
 * Calls `tool` of the execution with `args`, and resolves with its value; rejects with a
 * `ScriptToolError` when Daive refuses or fails, or cannot be reached.
 */
export const callTool = (tool: string, args: Readonly<Record<string, unknown>> = {}) =>
  new Promise<unknown>((resolve, reject) => {
    const socketPath = socket()
    if (socketPath === null) {
      reject(
        new ScriptToolError(
          tool,
          "Daive answers only a script Daive runs: $DAIVE_TOOLS is not set.",
        ),
      )
      return
    }
    let body: string
    try {
      body = JSON.stringify({ tool, args })
    } catch (error) {
      reject(
        new ScriptToolError(
          tool,
          `What the call carries cannot be written as JSON: ${error instanceof Error ? error.message : String(error)}`,
        ),
      )
      return
    }
    const asked = request(
      {
        socketPath,
        path: TOOLS_PATH,
        method: "POST",
        headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) },
        // A connection of its own for each call: no pool whose idle timeout could cut a held call,
        // and nothing left open once it is answered.
        agent: false,
      },
      (response) => {
        const chunks: Array<Buffer> = []
        response.on("data", (chunk: Buffer) => chunks.push(chunk))
        response.on("end", () => {
          const answer = answerOf(Buffer.concat(chunks).toString("utf8"))
          if (answer === null)
            reject(new ScriptToolError(tool, "Daive gave an answer that is not a call's."))
          else if (answer.ok) resolve(answer.value)
          else reject(new ScriptToolError(tool, answer.error))
        })
        response.on("error", (error) => reject(new ScriptToolError(tool, error.message)))
      },
    )
    asked.on("error", (error) => reject(new ScriptToolError(tool, error.message)))
    // The body, then the end once it is written: `end(body)` queues an empty write behind a body
    // the socket takes in several turns, which fails (EPIPE) when the server has read it all,
    // answered and closed in between, and the answer is lost.
    asked.write(body, (error) => {
      if (error === undefined || error === null) asked.end()
    })
  })
