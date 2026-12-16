import type { SandboxFault } from "@daive/sdk/contracts"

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
