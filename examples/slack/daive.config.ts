import { defineConfig } from "@daive/core"

/**
 * A project that shows what happens in my Slack, and has an agent of mine follow a channel of it: the
 * plugin and the agents', from the workspace. Its two tokens are not here (this file is committed):
 * they are typed on the vault's page. In the sandbox, the seed `ready` points the plugin at a fake
 * Slack, where I follow nothing yet; with the seed `follow`, I follow #incidents.
 */
export default defineConfig({
  name: "slack",
  plugins: ["@daive/plugin-agents", "@daive/plugin-slack"],
})
