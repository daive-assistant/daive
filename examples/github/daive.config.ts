import { defineConfig } from "@daive/core"

/**
 * A project that follows pull requests and issues on GitHub: one plugin, from the workspace. Its
 * token is not fixed here (this file is committed): it is set in Settings › Plugins › GitHub, and
 * kept in the vault. In the sandbox, the seed `ready` points the plugin at a fake GitHub.
 */
export default defineConfig({
  name: "github",
  plugins: ["@daive/plugin-github"],
})
