import { defineConfig } from "@daive/core"

/**
 * A project that keeps what it knows in a Neo4j: the base, the agents that write it, the schedules
 * that start them, and the issues of Linear its things are about. No address nor password is fixed
 * here (this file is committed): they are set in Settings › Plugins › Knowledge. In the sandbox,
 * the seed `ready` points the plugin at a fake Neo4j and a fake model.
 */
export default defineConfig({
  name: "knowledge",
  plugins: [
    "@daive/plugin-agents",
    "@daive/plugin-knowledge",
    "@daive/plugin-linear",
    "@daive/plugin-schedules",
  ],
})
