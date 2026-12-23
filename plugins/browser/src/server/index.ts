import { defineServerPlugin } from "@daive/sdk/server"
import { Layer } from "effect"
import { Browser } from "../shared/index.ts"
import { AgentBrowser } from "./adapters/AgentBrowser.ts"
import { PageFeed } from "./adapters/PageFeed.ts"
import { layer as tools } from "./application/BrowserTools.ts"
import { LiveBrowsers } from "./application/LiveBrowsers.ts"
import { rpcs } from "./application/Panel.ts"

export default defineServerPlugin(Browser, {
  layer: Layer.merge(tools, rpcs).pipe(
    Layer.provide(LiveBrowsers.layer),
    Layer.provide(PageFeed.layer),
    Layer.provide(AgentBrowser.layer),
  ),
})
