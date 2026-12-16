import { defineConfig } from "@daive/core"

/**
 * The smallest project: one plugin, kept beside it, with a page, a tool for Claude Code sessions
 * and one setting. `[name, options]` fixes that setting for the whole team: the Settings tab shows
 * it read only.
 */
export default defineConfig({
  name: "hello",
  plugins: [["@daive/plugin-hello", { greeting: "Hello there" }]],
})
