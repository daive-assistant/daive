import {
  conversation,
  coreTools,
  defineCue,
  defineSandboxPlugin,
  type Step,
  step,
} from "@daive/sdk/sandbox"
import { Effect } from "effect"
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

/** How long Claude sleeps in `loop-sleeps`, in minutes: it waits for the shop's pipeline. */
export const SLEEP_MINUTES = 30

/** One look of a watch: nothing new. */
const nothingNew = (n: number): ReadonlyArray<Step> => [
  step.say(`Look ${n}: the deploy is still green.`),
  step.result({ data: { did: "Looked at the deploy.", learned: "", outcome: "nothing" } }),
]

/** Only the sandbox loads this: a shop whose tests fail, and the rounds of a scripted Claude. */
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
    }),
  cues: [roundEnds],
  conversations: [
    // Every loop's session: 11, 11, 6, then stuck at 3 (its last turn, again and again).
    conversation("loop", {
      plays: { action: "loop:new" },
      turns: [
        roundTo(11, "Fixed the cart total.", "The cart rounds prices once, at the end."),
        roundTo(11, "Looked at the checkout tests.", "The checkout tests share a clock."),
        roundTo(6, "Fixed the checkout clock."),
        roundTo(3, "Kept the query string in the redirect."),
        roundTo(3, "Mocked the clock in session.test.ts."),
        roundTo(3, "Ran the suite file by file."),
        roundTo(3, "Read the three failing tests again."),
      ],
    }),
    // The session a new tack opens: another way, and the last three pass.
    conversation("loop-new-tack", {
      plays: { action: "loop:new", firstMessage: "New tack." },
      turns: [
        [
          step.say("The three last rounds all assumed the clock was the cause. It is the cache."),
          ...roundTo(0, "Cleared the cache between tests.", "The cache outlived each test."),
        ],
      ],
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
