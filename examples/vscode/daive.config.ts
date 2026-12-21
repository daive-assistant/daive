import { defineConfig } from "@daive/core"

/**
 * A project that opens Claude's files in VS Code: one plugin, from the workspace. In the sandbox,
 * a fake `code` stands for the editor, and the seed `ready` adds the repository Claude edits.
 */
export default defineConfig({
  name: "vscode",
  plugins: ["@daive/plugin-vscode"],
})
