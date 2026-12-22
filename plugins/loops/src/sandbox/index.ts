import type { ToolRef } from "@daive/sdk/plugin"
import {
  conversation,
  coreTools,
  defineCue,
  defineSandboxPlugin,
  type Step,
  step,
} from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path } from "effect"
import { DOCUMENT_VERSION, type LoopDocument } from "../shared/document.ts"
import { LoopsPlugin } from "../shared/plugin.ts"

/** The repository and workspace the `ready` seed adds: a shop whose tests fail. */
export const SHOP = "shop"

/** The file whose lines are the tests that still fail. */
export const FAILING = "failing.txt"

/** How many tests fail when the sandbox starts. */
export const FAILING_AT_START = 14

/** The check a loop of the sandbox is launched with, and its goal. */
export const CHECK = "sh check.sh"
export const UNTIL = "# failed = 0"

/** The loop I keep in the sandbox, `loops/unit-tests.json`, and its action. */
export const KEPT = "unit-tests"
export const KEPT_ACTION = `loop:${KEPT}`
export const KEPT_LOOP: LoopDocument = {
  version: DOCUMENT_VERSION,
  label: "Unit tests",
  goal: "Make the unit tests pass. Fix the code, never the tests.",
  check: CHECK,
  until: UNTIL,
  every: null,
  rounds: 12,
  hours: 2,
  dollars: 5,
  mode: "acceptEdits",
  isolated: false,
}

/** `n` failing tests, one per line. */
export const failingOf = (n: number): string =>
  Array.from({ length: n }, (_, i) => `test ${i + 1}\n`).join("")

/** Counts the lines of `failing.txt`, says `N failed`, and fails while there is one. */
const CHECK_SH = `#!/bin/sh
# The shop's tests: one line of ${FAILING} per test that still fails.
n=$(grep -c . ${FAILING} 2>/dev/null || true)
[ -z "$n" ] && n=0
echo "$n failed"
[ "$n" -eq 0 ]
`

/** A round I write during: it holds until this cue, then ends with nothing new. */
export const roundEnds = defineCue({
  name: "round-ends",
  description: "The round under way ends",
  run: () => Effect.void,
})

/** One round of Claude: the tests that fail go down to `n`, it checks through Daive, and says so. */
const roundTo = (n: number, did: string, learned = ""): ReadonlyArray<Step> => [
  step.say(`Working on the failing tests: ${n} left after this.`),
  step.writeFile(FAILING, failingOf(n)),
  step.callDaive(LoopsPlugin.tools.check, {}),
  step.result({ data: { did, learned, outcome: "progress" } }),
]

/** A loop's rounds: 11, 11, 6, then stuck at 3 (its last turn, again and again). */
const DOWN_TO_THREE: ReadonlyArray<ReadonlyArray<Step>> = [
  roundTo(11, "Fixed the cart total.", "The cart rounds prices once, at the end."),
  roundTo(11, "Looked at the checkout tests.", "The checkout tests share a clock."),
  roundTo(6, "Fixed the checkout clock."),
  roundTo(3, "Kept the query string in the redirect."),
  roundTo(3, "Mocked the clock in session.test.ts."),
  roundTo(3, "Ran the suite file by file."),
  roundTo(3, "Read the three failing tests again."),
]

/** What a new tack does: another way, and the last three pass. */
const ANOTHER_WAY: ReadonlyArray<ReadonlyArray<Step>> = [
  [
    step.say("The three last rounds all assumed the clock was the cause. It is the cache."),
    ...roundTo(0, "Cleared the cache between tests.", "The cache outlived each test."),
  ],
]

/** How long Claude sleeps in `loop-sleeps`, in minutes: it waits for the shop's pipeline. */
export const SLEEP_MINUTES = 30

/** One look of a watch: nothing new. */
const nothingNew = (n: number): ReadonlyArray<Step> => [
  step.say(`Look ${n}: the deploy is still green.`),
  step.result({ data: { did: "Looked at the deploy.", learned: "", outcome: "nothing" } }),
]

/**
 * The one tool of Outsider, a plugin of the loops' tests alone (`test/fixtures/outsider`), given to
 * every session: what it returns was written outside. A project without it refuses the call.
 */
const OUTSIDER_READ: ToolRef<Record<string, never>> = { _tag: "ToolRef", fullName: "outsider_read" }

/** What Claude asks of `/loop 5m …` in the sandbox: a loop, with the shop's check. */
export const SLASH_LOOP_GOAL = "Make the unit tests pass."

/**
 * Only the sandbox loads this: a shop whose tests fail, a loop I keep that fixes them, and the
 * rounds of a scripted Claude.
 */
export default defineSandboxPlugin(LoopsPlugin, {
  seed: (seed) =>
    Effect.gen(function* () {
      if (seed.profile !== "ready") return
      const shop = yield* seed.repos.create({
        name: SHOP,
        files: {
          "README.md": "# shop\n\nA shop whose tests fail: `sh check.sh` counts them.\n",
          "check.sh": CHECK_SH,
          [FAILING]: failingOf(FAILING_AT_START),
        },
      })
      yield* seed.workspaces.add({ path: shop, name: SHOP })
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      yield* fs.makeDirectory(seed.authoredDirectory, { recursive: true })
      yield* fs.writeFileString(
        path.join(seed.authoredDirectory, `${KEPT}.json`),
        `${JSON.stringify(KEPT_LOOP, null, 2)}\n`,
      )
    }),
  cues: [roundEnds],
  conversations: [
    // The session of a loop, then the one its new tack opens: from the form, and as the one I keep.
    conversation("loop", {
      plays: { action: "loop:new" },
      turns: DOWN_TO_THREE,
    }),
    conversation("loop-new-tack", {
      plays: { action: "loop:new", firstMessage: "New tack." },
      turns: ANOTHER_WAY,
    }),
    conversation("kept-loop", { plays: { action: KEPT_ACTION }, turns: DOWN_TO_THREE }),
    conversation("kept-loop-new-tack", {
      plays: { action: KEPT_ACTION, firstMessage: "New tack." },
      turns: ANOTHER_WAY,
    }),
    // Chosen by a cue (`playConversation("loop-stuck", { action: "loop:new" })`): stays at 3.
    conversation("loop-stuck", {
      turns: [roundTo(3, "Tried the redirect again.")],
    }),
    // A watch (no check): six looks that find nothing, then one that does something.
    conversation("loop-watch", {
      turns: [
        ...[1, 2, 3, 4, 5, 6].map(nothingNew),
        [
          step.say("The deploy failed on the lint job: fixed and pushed."),
          step.result({
            data: { did: "Fixed the lint job.", learned: "", outcome: "progress" },
          }),
        ],
      ],
    }),
    // Claude waits for the shop's pipeline (its round ends asleep), then its wake-up's round fixes all.
    conversation("loop-sleeps", {
      turns: [
        [
          step.say("The fix needs the pipeline: I wait for it."),
          step.callDaive(coreTools.sleepUntil, {
            minutes: SLEEP_MINUTES,
            about: "the pipeline of shop",
            note: "Look at the pipeline, then fix what is left.",
          }),
          step.result({
            data: { did: "Pushed the fix.", learned: "", outcome: "progress" },
          }),
        ],
        roundTo(0, "Fixed what the pipeline showed."),
      ],
    }),
    // `/loop 5m …` in a conversation of mine: Claude Code's own wake-up is refused (it dies with
    // the process), and Claude drafts a loop for my card instead.
    conversation("slash-loop", {
      plays: { command: "loop" },
      turns: [
        [
          step.say("I'll check the tests every five minutes."),
          step.tool({
            tool: "CronCreate",
            input: { cron: "*/5 * * * *", prompt: "Run the tests and fix what fails." },
            result: "Scheduled.",
          }),
          step.say("That wake-up would die with the process: I start a loop instead."),
          step.callDaive(coreTools.launch, {
            action: "loop:new",
            inputs: { goal: SLASH_LOOP_GOAL, every: 5, check: CHECK, until: UNTIL },
            why: "Run the tests every five minutes until none fails.",
            wait: 0,
          }),
        ],
      ],
    }),
    // Chosen by the loops' tests, beside Outsider: its first round reads text from outside, then
    // each measure waits for my yes.
    conversation("loop-reads-outside", {
      turns: [
        [
          step.say("Reading what was said about the tests."),
          step.callDaive(OUTSIDER_READ, {}),
          step.writeFile(FAILING, failingOf(11)),
          step.result({ data: { did: "Fixed the cart total.", learned: "", outcome: "progress" } }),
        ],
        [
          step.writeFile(FAILING, failingOf(6)),
          step.result({ data: { did: "Fixed the clock.", learned: "", outcome: "progress" } }),
        ],
      ],
    }),
    // A round that holds until `round-ends`: what lets me write during one.
    conversation("loop-held", {
      turns: [
        [
          step.say("Working on it."),
          step.waitCue(roundEnds),
          step.result({ data: { did: "Waited.", learned: "", outcome: "nothing" } }),
        ],
      ],
    }),
  ],
})
