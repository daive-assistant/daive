import { defineWebPlugin } from "@daive/sdk/web"
import { NotionPlugin } from "../shared/index.ts"

/** The web side of Notion. Its pages come next. */
export default defineWebPlugin(NotionPlugin, {})
