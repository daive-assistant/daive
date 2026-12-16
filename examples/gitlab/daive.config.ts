import { defineConfig } from "@daive/core"

/**
 * A project that follows merge requests on GitLab: one plugin, from the workspace. Its address and
 * token are not fixed here (this file is committed): they are set in Settings › Plugins › GitLab,
 * the token going to the vault. In the sandbox, the seed `ready` sets them to a fake GitLab.
 */
export default defineConfig({
  name: "gitlab",
  plugins: ["@daive/plugin-gitlab"],
})
