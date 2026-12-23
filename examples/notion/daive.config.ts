import { defineConfig } from "@daive/core"

/**
 * A project that follows pages of Notion: one plugin, from the workspace. Its token is not fixed
 * here (this file is committed): it is set in Settings › Plugins › Notion, and kept in the vault.
 * In the sandbox, the seed `ready` points the plugin at a fake Notion.
 */
export default defineConfig({
  name: "notion",
  plugins: ["@daive/plugin-notion"],
})
