import type { ComponentsMessages } from "../messages.ts"
import type { FlowStatus } from "./model.ts"

/** The word of each status, in the components' catalog. */
export const STATUS_KEY = {
  pending: "flowPending",
  running: "flowRunning",
  waiting: "flowWaiting",
  done: "flowDone",
  failed: "flowFailed",
  stopped: "flowStopped",
  interrupted: "flowInterrupted",
} as const satisfies Record<FlowStatus, keyof (typeof ComponentsMessages)["messages"]["en"]>
