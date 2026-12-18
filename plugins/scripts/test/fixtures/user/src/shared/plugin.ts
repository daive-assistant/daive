import { definePlugin } from "@daive/sdk/plugin"
import { UserRpcs } from "./rpcs.ts"

/** The user, declared once: its RPCs. */
export const User = definePlugin("user", { rpcs: UserRpcs })
