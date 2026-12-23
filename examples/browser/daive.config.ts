import { defineConfig } from "@daive/core"

/**
 * A project whose sessions have a browser: one plugin, from the workspace. In the sandbox, the
 * browser is a fake and its sites are a theatre shop.
 */
export default defineConfig({
  name: "browser",
  plugins: ["@daive/plugin-browser"],
})
