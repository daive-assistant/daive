import { defineConfig } from "@daive/core"

/**
 * A project for a team: the merge requests of its GitLab, and the agents it writes and launches on
 * them, by hand or from an automation. The agents live in this project, in `agents/<name>.json`,
 * kept in git. GitLab's address and token are not fixed here (this file is committed): they are set
 * in Settings › Plugins › GitLab. Posting a review is off until each person allows it; a team that
 * wants it on for everyone fixes it with `["@daive/plugin-gitlab", { allowWrites: true }]`, and
 * every post still waits for a yes. In the sandbox, the seed `ready` sets all of it to a fake GitLab.
 */
export default defineConfig({
  name: "team",
  plugins: ["@daive/plugin-agents", "@daive/plugin-gitlab", "@daive/plugin-scripts"],
})
