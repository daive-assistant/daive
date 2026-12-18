import { definePlugin } from "@daive/sdk/plugin"
import { ScriptRpcs } from "./rpcs.ts"

/** The scripts plugin, declared once: its RPCs, which every side and the tests take by reference. */
export const ScriptsPlugin = definePlugin("scripts", { rpcs: ScriptRpcs })
