import { PluginsMessages, Refused } from "@daive/sdk/contracts"
import type * as Sdk from "@daive/sdk/server"
import { Effect } from "effect"
import { type HeldSessions, textsOf, turnTextOf } from "../sessions/index.ts"

/** What the facade of a plugin reads: the sessions, whole, and the scrubbing of the core. */
export interface SessionTextsDeps {
  readonly held: Pick<HeldSessions["Service"], "entries">
  /** The core's `Redactor`, as a plugin's is: the vault's values and the known shapes. */
  readonly scrub: (text: string) => Effect.Effect<string>
}

/**
 * The SDK's `SessionTexts` of the plugin `id`, built on the core's sessions (never the plugin's
 * `Sessions` facade): refused, every call, unless its manifest declares `reads: ["conversations"]`.
 * Only what was said leaves, each text scrubbed whole, then cut: a cut never hides half a secret
 * from the scrubbing.
 */
export const sessionTextsOf = (
  id: string,
  reads: ReadonlyArray<string>,
  deps: SessionTextsDeps,
): Sdk.SessionTexts["Service"] => ({
  read: Effect.fn("app.SessionTexts.read")(function* (session: string) {
    yield* Effect.annotateCurrentSpan("plugin", id)
    if (!reads.includes("conversations")) {
      return yield* new Refused({
        message: PluginsMessages.text("conversationsUndeclared", { id }),
      })
    }
    return yield* Effect.forEach(textsOf(yield* deps.held.entries(session)), (said) =>
      Effect.map(deps.scrub(said.text), (text) => ({ ...said, text: turnTextOf(text) })),
    )
  }),
})
