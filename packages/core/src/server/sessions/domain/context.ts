import type { ContextUsage } from "@daive/sdk/contracts"

/** What a call of the model was sent and wrote back, in tokens (`ContextMeasured`). */
export interface Measured {
  readonly model: string
  readonly inputTokens: number
  readonly cacheCreationTokens: number
  readonly cacheReadTokens: number
  readonly outputTokens: number
}

/** A model and the size of its context window (`ModelWindow`). */
export interface Window {
  readonly model: string
  readonly canonical: string | null
  readonly tokens: number
}

/**
 * A session's context after a call measured `measured`: its counts, and the window it knew of the
 * same model. `null` when nothing changed: the blocks of one answer all tell the same counts.
 */
export const contextAfter = (
  before: ContextUsage | null,
  measured: Measured,
): ContextUsage | null => {
  const windowTokens =
    before !== null && before.model === measured.model ? before.windowTokens : null
  const after: ContextUsage = {
    model: measured.model,
    inputTokens: measured.inputTokens,
    cacheCreationTokens: measured.cacheCreationTokens,
    cacheReadTokens: measured.cacheReadTokens,
    outputTokens: measured.outputTokens,
    windowTokens,
  }
  return before !== null &&
    before.model === after.model &&
    before.inputTokens === after.inputTokens &&
    before.cacheCreationTokens === after.cacheCreationTokens &&
    before.cacheReadTokens === after.cacheReadTokens &&
    before.outputTokens === after.outputTokens
    ? null
    : after
}

/** `model` without the variant Claude Code may name it with: `claude-opus-5-5[1m]` → `claude-opus-5-5`. */
const bare = (model: string): string => model.replace(/\[[^\]]*\]$/, "")

/**
 * The window of `model` among those a turn told: the one named as it is, else the largest of
 * those it is the variant or canonical id of (`[1m]` is the variant a 1M window was asked with);
 * `null` when none is its.
 */
export const windowOf = (model: string, windows: ReadonlyArray<Window>): number | null => {
  const exact = windows.find((one) => one.model === model)
  if (exact !== undefined) return exact.tokens
  const same = windows.filter(
    (one) => bare(one.model) === bare(model) || one.canonical === bare(model),
  )
  return same.length === 0 ? null : Math.max(...same.map((one) => one.tokens))
}

/** `context` with the window the turn told for its model; `null` when that changes nothing. */
export const withWindow = (
  context: ContextUsage | null,
  windows: ReadonlyArray<Window>,
): ContextUsage | null => {
  if (context === null) return null
  const tokens = windowOf(context.model, windows)
  return tokens === null || tokens === context.windowTokens
    ? null
    : { ...context, windowTokens: tokens }
}
