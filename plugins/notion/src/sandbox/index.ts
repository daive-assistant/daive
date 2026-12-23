import { defineSandboxPlugin } from "@daive/sdk/sandbox"
import { NotionPlugin } from "../shared/index.ts"

/** Only the sandbox loads this. Its fake Notion, its seed, its cues and its conversations come next. */
export default defineSandboxPlugin(NotionPlugin, {})
