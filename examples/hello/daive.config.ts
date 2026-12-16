import { defineConfig } from "@daive/core"

/** The smallest project: one plugin, kept beside it, with a page and a call to its server side. */
export default defineConfig({
  name: "hello",
  plugins: ["@daive/plugin-hello"],
})
