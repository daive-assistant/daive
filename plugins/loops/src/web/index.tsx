import { defineWebPlugin } from "@daive/sdk/web"
import { LoopsPlugin } from "../shared/plugin.ts"

/** The web side of loops: no page and no navigation; its looks come with the action. */
export default defineWebPlugin(LoopsPlugin, {})
