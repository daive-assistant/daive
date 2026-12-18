import { step } from "../../../packages/sdk/src/sandbox/index.ts"
import { Incidents } from "./plugin.ts"

/** A scripted call of a tool, with an argument its parameters do not take. */
export const call = step.callDaive(Incidents.tools.acknowledge, { id: "1", nte: "On it." })
