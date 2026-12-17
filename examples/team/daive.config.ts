import { defineConfig } from "@daive/core"

/**
 * A project for a team: the merge requests of its GitLab, and the agents (`agents/<name>.json`) and
 * scripts (`scripts/<name>/`) it writes and keeps in git. GitLab's address and token are set in
 * Settings › Plugins › GitLab, never here: this file is committed. Writing on GitLab is off until
 * each person allows it, or the team fixes it on with
 * `["@daive/plugin-gitlab", { allowWrites: true }]`; a write then still asks, unless a script that
 * person approved declares it. In the sandbox, the seed `ready` connects all of it to a fake GitLab.
 */
export default defineConfig({
  name: "team",
  plugins: ["@daive/plugin-agents", "@daive/plugin-gitlab", "@daive/plugin-scripts"],
})
