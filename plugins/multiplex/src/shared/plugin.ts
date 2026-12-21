import { definePlugin } from "@daive/sdk/plugin"

/**
 * The wall, declared once: it has no server side, no setting, no store and no tool. It reads what
 * the core already follows (the sessions, the work, the attention) and answers nothing itself.
 */
export const Multiplex = definePlugin("multiplex", {})
