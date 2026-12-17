import { defineConfig } from "@daive/core"

/**
 * A project for a team: the merge requests of its GitLab, and the agents it writes and launches on
 * them, by hand or from an automation. The agents live in this project, in `agents/<name>.json`,
 * kept in git. GitLab's address and token are not fixed here (this file is committed): they are set
 * in Settings › Plugins › GitLab. Posting a review is off until each person allows it; a team that
 * wants it on for everyone fixes it with `["@daive/plugin-gitlab", { allowWrites: true }]`, and
 * every post still waits for a yes. In the sandbox, the seed `ready` sets all of it to a fake GitLab.
 *
 * Scripts live in this project too, in `scripts/<name>/` (`script.json`, `script.ts`), kept in git
 * like the agents. A script reaches GitLab through its functions and its store, never with its
 * token, and a write asks unless `script.json` declares it and its person approved the folder.
 * `scripts/.types/` is written by Daive for the editors and ignores itself: it is never committed. A
 * rule that fires alone starts only a script as its person last approved it.
 */
export default defineConfig({
  name: "team",
  plugins: ["@daive/plugin-agents", "@daive/plugin-gitlab", "@daive/plugin-scripts"],
})
