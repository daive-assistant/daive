import { defineConfig } from "@daive/core"

/**
 * A project that follows the incidents of a status page: one plugin, kept beside it, written on the
 * handle, the remote client and the proof of a remote plugin. Its address and token are set in
 * Settings › Plugins › Incidents; in the sandbox, the seed `ready` sets them to a fake status page.
 */
export default defineConfig({
  name: "remote",
  plugins: ["@daive/plugin-incidents"],
})
