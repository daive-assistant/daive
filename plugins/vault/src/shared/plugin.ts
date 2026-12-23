import { definePlugin } from "@daive/sdk/plugin"

/**
 * The bridges, declared once: no server side, no setting, no store and no tool. What it brings is
 * read by the keeper (`src/runtime/keeper.ts`), which alone holds a value; its page shows what the
 * vault says of my bridges.
 */
export const Vault = definePlugin("vault", {})
