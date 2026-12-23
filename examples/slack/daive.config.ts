import { defineConfig } from "@daive/core"

/**
 * A project that shows what happens in my Slack: one plugin, from the workspace. Its two tokens are
 * not here (this file is committed): they are typed on the vault's page. In the sandbox, the seed
 * `ready` points the plugin at a fake Slack.
 */
export default defineConfig({
  name: "slack",
  plugins: ["@daive/plugin-slack"],
})
