import { defineConfig } from "@daive/core"

/**
 * A project that follows issues on Linear: one plugin, from the workspace. Its key is not fixed
 * here (this file is committed): it is set in Settings › Plugins › Linear, and kept in the vault.
 * In the sandbox, the seed `ready` points the plugin at a fake Linear; the seed `many` gives that
 * fake 1,200 issues more.
 */
export default defineConfig({
  name: "linear",
  plugins: ["@daive/plugin-linear"],
})
