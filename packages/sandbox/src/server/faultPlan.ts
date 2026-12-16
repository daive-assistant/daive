import type { RemoteFault } from "@daive/sdk/contracts"

/** What a fake remote answers a request in place of its world: a status and its body. */
export interface FaultAnswer {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
  readonly body: { readonly message: string }
}

/** What becomes of one request to a fake remote under a fault, after `delayMs`. */
export interface RemotePlan {
  readonly delayMs: number
  /** `pass`: the remote answers from its world; `drop`: the connection is cut, no answer. */
  readonly answer: "pass" | "drop" | FaultAnswer
}

/** A remote's own words for a status, as a service would put them (not Daive's). */
const REASONS: Readonly<Record<number, string>> = {
  401: "401 Unauthorized",
  429: "429 Too Many Requests",
  500: "500 Internal Server Error",
}

/** What a fake remote does with a request while `fault` holds (none: it answers as usual). Pure. */
export const remotePlanOf = (fault: RemoteFault | undefined): RemotePlan => {
  if (fault === undefined) return { delayMs: 0, answer: "pass" }
  const { latencyMs: delayMs, error } = fault
  if (error === null) return { delayMs, answer: "pass" }
  if (error._tag === "Unreachable") return { delayMs, answer: "drop" }
  return {
    delayMs,
    answer: {
      status: error.status,
      headers:
        error.retryAfterSeconds === null ? {} : { "retry-after": String(error.retryAfterSeconds) },
      body: { message: REASONS[error.status] ?? String(error.status) },
    },
  }
}
