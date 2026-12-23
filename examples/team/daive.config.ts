import { defineConfig } from "@daive/core"

/**
 * A project for a team: the merge requests of its GitLab, the issues of its Linear, and the agents
 * (`agents/<name>.json`), scripts (`scripts/<name>/`), schedules (`schedules/<name>.json`) and
 * workflows (`workflows/<name>.json`) it writes and keeps in git; its loops, where Claude starts
 * over until a check says it is done; its own pages (`pages/<name>.json`); and the wall of every
 * session at work. GitLab's address and
 * token, and Linear's key, are set in Settings › Plugins, never here: this file is committed.
 * Writing on GitLab is off until each person allows it, or the team fixes it on with
 * `["@daive/plugin-gitlab", { allowWrites: true }]`; a write then still asks, unless a script that
 * person approved declares it. In the sandbox, the seed `ready` connects all of it to a fake GitLab
 * and a fake Linear.
 */
export default defineConfig({
  name: "team",
  plugins: [
    "@daive/plugin-agents",
    "@daive/plugin-gitlab",
    "@daive/plugin-linear",
    "@daive/plugin-loops",
    "@daive/plugin-mcp-tools",
    "@daive/plugin-multiplex",
    "@daive/plugin-pages",
    "@daive/plugin-schedules",
    "@daive/plugin-scripts",
    "@daive/plugin-skills",
    "@daive/plugin-templates",
    "@daive/plugin-workflows",
  ],
})
