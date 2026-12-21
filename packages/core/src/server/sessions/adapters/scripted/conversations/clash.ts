import { conversation, step } from "@daive/sdk/sandbox"

/** The cue both clash conversations hold on, their first turn done: `daive happen clash-settle`. */
export const CLASH_SETTLE = "clash-settle"

/** `src/index.js` and `README.md` of the sandbox's `api`, as its commit holds them. */
const INDEX = 'export const health = () => ({ status: "ok" })\n'
const README = "# api\n\nThe API of the sandbox's made-up product.\n"

/**
 * Two sessions in two worktrees of `api` that change the same lines: the collision radar finds
 * them. Each rewrites `src/index.js` its own way and adds a line at the end of `README.md` (both
 * only add there: no chip for it), then holds on `clash-settle`. Their second turn settles it:
 * `clash-b` puts the lines of the base back and moves its change to a file of its own; `clash-a`
 * keeps its lines.
 */
export const clashA = conversation("clash-a", {
  turns: [
    [
      step.say("I add the uptime to the health check."),
      step.writeFile(
        "src/index.js",
        'export const health = () => ({ status: "ok", uptime: process.uptime() })\n',
      ),
      step.writeFile("README.md", `${README}\nThe health check says how long the API has run.\n`),
      step.say("Done: `health()` gives the uptime."),
      step.waitCue({ name: CLASH_SETTLE }),
    ],
    [step.say("I keep my lines of `src/index.js`: nothing to change on my side.")],
  ],
})

export const clashB = conversation("clash-b", {
  turns: [
    [
      step.say("I add the version to the health check."),
      step.writeFile(
        "src/index.js",
        'export const health = () => ({ status: "ok", version: "1.4.0" })\n',
      ),
      step.writeFile("README.md", `${README}\nThe health check says which version runs.\n`),
      step.say("Done: `health()` gives the version."),
      step.waitCue({ name: CLASH_SETTLE }),
    ],
    [
      step.say("I put the lines of `src/index.js` back and move my change to a file of its own."),
      step.writeFile("src/index.js", INDEX),
      step.writeFile("src/version.js", 'export const version = () => ({ version: "1.4.0" })\n'),
      step.say("Done: `src/index.js` is as in the base, the version is in `src/version.js`."),
    ],
  ],
})
