import { defineConfig } from "@daive/core"

/**
 * A project whose secrets are kept in Infisical: one plugin, from the workspace. No credential is
 * here (this file is committed): a bridge is added on the vault's own page. In the sandbox, the
 * seed `ready` opens a bridge on a fake Infisical, which gives the token of a made-up service.
 */
export default defineConfig({
  name: "vault",
  plugins: ["@daive/plugin-vault"],
})
