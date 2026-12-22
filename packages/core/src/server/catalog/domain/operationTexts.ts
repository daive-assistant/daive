/**
 * What a model reads of the tools the core derives from operations, and a run's body of the
 * functions it calls: the `target` parameter and the refusals a call can be fixed from. In English,
 * like every sentence a model is told; never shown to the person.
 */
export const OPERATION_TEXTS = {
  targetParameter:
    "The target: a reference or a URL (e.g. team/api!42). Optional when this session was opened by a run on exactly one target of this kind.",
  unknownTarget: (kind: string) =>
    `The target does not name exactly one target of kind ${kind}: give its reference or its URL.`,
  targetNeeded: (kind: string) =>
    `Name the target: a reference or a URL of a target of kind ${kind}.`,
  targetGone: (id: string) =>
    `The target ${id} could not be read: it may be gone, or its source did not answer.`,
  inputMissing: (name: string) => `The input "${name}" is required.`,
  inputInvalid: (name: string, reason: string) => `The input "${name}" is invalid: ${reason}`,
  timedOut: "It did not answer within 30 seconds.",
  timedOutWrite:
    "It did not answer within 30 seconds. It writes outside: it may have been done, in part. Check its target before calling it again.",
  unknownFunction: (id: string) => `No plugin of this project offers the function ${id}.`,
  partial: "Part of it was done before it failed; what it did:",
  noTarget: "It takes no target: name none.",
  nobodyBehind:
    "Nobody is behind this session: it was not launched by the person and nobody follows it, so a write operation never leaves it.",
} as const
