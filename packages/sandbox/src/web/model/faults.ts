import type { RemoteFault, SandboxFault, SandboxFaultInput } from "@daive/sdk/contracts"

/** What every scripted turn does while the faults `held` hold: as written, fail, or hit the quota. */
export type TurnChoice = "normal" | "fail" | "quota"

export const turnChoiceOf = (held: ReadonlyArray<SandboxFault>): TurnChoice => {
  const turn = held.find((one) => one._tag === "Turn")
  return turn?._tag === "Turn" ? turn.outcome : "normal"
}

/** When the socket cut among `held` ends (milliseconds since the epoch), `null` without one. */
export const socketCutUntil = (held: ReadonlyArray<SandboxFault>): number | null => {
  const cut = held.find((one) => one._tag === "Socket")
  return cut?._tag === "Socket" ? cut.until : null
}

/** What a fake remote answers, as the select of its row says it. */
export const REMOTE_ANSWERS = ["normal", "500", "401", "429", "unreachable"] as const
export type RemoteAnswer = (typeof REMOTE_ANSWERS)[number]

/** The row of one fake remote before it is applied: its latency, its answer, a 429's retry-after. */
export interface RemoteDraft {
  readonly latencyMs: number | null
  readonly answer: RemoteAnswer
  readonly retryAfterSeconds: number | null
}

/** A 429's `retry-after` when none was typed. */
export const DEFAULT_RETRY_AFTER = 30

/** The row of a fake remote as its fault sets it; a normal one without. */
export const draftOf = (fault: RemoteFault | undefined): RemoteDraft => {
  if (fault === undefined) {
    return { latencyMs: 0, answer: "normal", retryAfterSeconds: DEFAULT_RETRY_AFTER }
  }
  const { error } = fault
  return {
    latencyMs: fault.latencyMs,
    answer:
      error === null ? "normal" : error._tag === "Unreachable" ? "unreachable" : `${error.status}`,
    retryAfterSeconds:
      error?._tag === "Status" && error.retryAfterSeconds !== null
        ? error.retryAfterSeconds
        : DEFAULT_RETRY_AFTER,
  }
}

const whole = (value: number | null, max: number): number =>
  value === null || !Number.isFinite(value) ? 0 : Math.min(max, Math.max(0, Math.round(value)))

/**
 * The fault a row asks for, or `null` when it asks for none (no latency, a normal answer): the
 * remote's fault is then removed.
 */
export const faultOfDraft = (plugin: string, draft: RemoteDraft): SandboxFaultInput | null => {
  const latencyMs = whole(draft.latencyMs, 60_000)
  const error: RemoteFault["error"] =
    draft.answer === "normal"
      ? null
      : draft.answer === "unreachable"
        ? { _tag: "Unreachable" }
        : {
            _tag: "Status",
            status: Number(draft.answer) as 500 | 401 | 429,
            retryAfterSeconds: draft.answer === "429" ? whole(draft.retryAfterSeconds, 3600) : null,
          }
  return latencyMs === 0 && error === null ? null : { _tag: "Remote", plugin, latencyMs, error }
}
