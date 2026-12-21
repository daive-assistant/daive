import { PluginsMessages, Refused, type SessionEdit } from "@daive/sdk/contracts"
import type * as Sdk from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import {
  type EditsRead,
  type FoundEdit,
  type HeldSessions,
  readEdits,
  startEdits,
  whyTextOf,
} from "../sessions/index.ts"

/** What the facade of a plugin reads: the sessions, whole, and the scrubbing of the core. */
export interface SessionEditsDeps {
  readonly held: HeldSessions["Service"]
  /** The core's `Redactor`, as a plugin's is: the vault's values and the known shapes. */
  readonly scrub: (text: string) => Effect.Effect<string>
}

/** `found` as a plugin gets it: its words scrubbed, then cut. */
const finished = (scrub: SessionEditsDeps["scrub"], found: FoundEdit): Effect.Effect<SessionEdit> =>
  Effect.map(scrub(found.why.text), (text) => ({
    ...found,
    why: { text: whyTextOf(text), said: found.why.said },
  }))

/**
 * The SDK's `SessionEdits` of the plugin `id`, built on the core's sessions (never the plugin's
 * `Sessions` facade): refused, every call, unless its manifest declares `reads: ["sessionEdits"]`.
 * A session's conversation is read from its first entry, so that its turns are counted as its page
 * counts them; only the edits leave, each with the words that led to it, scrubbed and cut.
 */
export const sessionEditsOf = (
  id: string,
  reads: ReadonlyArray<string>,
  deps: SessionEditsDeps,
): Sdk.SessionEdits["Service"] => ({
  watch: (session) =>
    reads.includes("sessionEdits")
      ? Stream.unwrap(
          Effect.map(deps.held.get(session), ({ cwd }) =>
            deps.held.watch(session).pipe(
              Stream.mapAccum(
                (): EditsRead => startEdits(session, cwd),
                (read, entry) => readEdits(read, entry),
              ),
              Stream.mapEffect((found) => finished(deps.scrub, found)),
            ),
          ),
        ).pipe(Stream.withSpan("app.SessionEdits.watch", { attributes: { plugin: id } }))
      : Stream.fail(
          new Refused({ message: PluginsMessages.text("sessionEditsUndeclared", { id }) }),
        ),
})
