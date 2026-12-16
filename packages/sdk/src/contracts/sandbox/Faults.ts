import { Schema } from "effect"

/** How long the socket can be cut, in seconds: the web's connections come back after it. */
export const SOCKET_CUT_SECONDS = { min: 1, max: 60, default: 6 } as const

/** Every turn of a scripted session started while it holds fails, or hits the quota. */
export const TurnFault = Schema.TaggedStruct("Turn", {
  outcome: Schema.Literals(["fail", "quota"]),
})
export type TurnFault = typeof TurnFault.Type

/**
 * A fault of the sandbox, active until removed; a cut socket comes back by itself at `until`
 * (milliseconds since the epoch), as nothing could reach the sandbox to remove it meanwhile.
 */
export const SandboxFault = Schema.Union([
  Schema.TaggedStruct("Socket", { until: Schema.Number }),
  TurnFault,
])
export type SandboxFault = typeof SandboxFault.Type

/** A fault to set: a cut of the socket says for how long. */
export const SandboxFaultInput = Schema.Union([
  Schema.TaggedStruct("Socket", {
    seconds: Schema.Int.check(
      Schema.isBetween({ minimum: SOCKET_CUT_SECONDS.min, maximum: SOCKET_CUT_SECONDS.max }),
    ),
  }),
  TurnFault,
])
export type SandboxFaultInput = typeof SandboxFaultInput.Type

/** Which fault to remove: there is at most one cut and one for the turns. */
export const SandboxFaultKey = Schema.Union([
  Schema.TaggedStruct("Socket", {}),
  Schema.TaggedStruct("Turn", {}),
])
export type SandboxFaultKey = typeof SandboxFaultKey.Type

/** The key of `fault`: what `ClearFault` names it by. */
export const faultKeyOf = (fault: SandboxFault | SandboxFaultInput): SandboxFaultKey => ({
  _tag: fault._tag,
})

const sameKey = (a: SandboxFaultKey, b: SandboxFaultKey): boolean => a._tag === b._tag

/** `faults` without the one `key` names. */
export const withoutFault = (
  faults: ReadonlyArray<SandboxFault>,
  key: SandboxFaultKey,
): ReadonlyArray<SandboxFault> => faults.filter((one) => !sameKey(faultKeyOf(one), key))

/**
 * `faults` with `input` set at `now`, in place of the one of the same key: the socket first, then
 * the turns.
 */
export const withFault = (
  faults: ReadonlyArray<SandboxFault>,
  input: SandboxFaultInput,
  now: number,
): ReadonlyArray<SandboxFault> => {
  const fault: SandboxFault =
    input._tag === "Socket" ? { _tag: "Socket", until: now + input.seconds * 1000 } : input
  const key = faultKeyOf(fault)
  const at = faults.findIndex((one) => sameKey(faultKeyOf(one), key))
  if (at !== -1) return faults.map((one, index) => (index === at ? fault : one))
  const order = { Socket: 0, Turn: 1 } as const
  return [...faults, fault].toSorted((a, b) => order[a._tag] - order[b._tag])
}

/** The faults that still hold at `now`: a cut socket past its end is over. */
export const activeFaults = (
  faults: ReadonlyArray<SandboxFault>,
  now: number,
): ReadonlyArray<SandboxFault> => faults.filter((one) => one._tag !== "Socket" || one.until > now)
