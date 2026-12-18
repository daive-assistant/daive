import { Effect, Layer } from "effect"
import { ClaudeLimit } from "../runs/index.ts"
import { Quota } from "../sessions/index.ts"

/**
 * The runs' port to Claude's limits (`ClaudeLimit`), wired on the sessions' `Quota`: what was last
 * read of them, by a page that watches them or by a session Claude refused.
 */
export const ClaudeLimitLive = Layer.effect(
  ClaudeLimit,
  Effect.gen(function* () {
    const quota = yield* Quota
    return ClaudeLimit.of({
      reading: quota.latest,
      readIfOlderThan: quota.readIfOlderThan,
    })
  }),
)
