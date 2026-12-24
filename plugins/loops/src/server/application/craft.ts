import { Refused } from "@daive/sdk/contracts"
import { Crafts, problemsForModel } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { LoopsMessages } from "../../messages.ts"
import { LABEL_AT_MOST, LOOP_MODES, UNNAMED } from "../../shared/document.ts"
import { LoopsPlugin } from "../../shared/plugin.ts"
import { LoopFiles } from "./LoopFiles.ts"

const REFERENCE = `A loop launches Claude round after round on one goal, until a command Daive runs itself says it is done, or a bound is reached. The person picks the folder at each launch.

The file (version 1), named with lower case letters, digits and dashes, never "${UNNAMED}". Every field is required, null where it says so.
- version: 1.
- label: its title, ${LABEL_AT_MOST} characters at most.
- goal: what Claude works on, written as the person would write it in the terminal.
- check: the command that measures it, run in the loop's folder ("pnpm test"), or null for a watch, which ends at its bounds.
- until: the number that check prints and what it must reach, # where the number is: "# failed = 0", "coverage: # >= 80" (=, <= or >=). null: done when the check succeeds.
- every: minutes between two rounds, or null to start again at once.
- rounds, hours, dollars: its bounds, numbers. It asks the person once one is reached.
- mode: ${LOOP_MODES.map((one) => `"${one}"`).join(", ")}: what Claude may do without asking.
- isolated: true to work in a worktree of its own.
- workspaces: optional, [{ "repo": "<host/path>" or null, "name": "<name>" }]: the only ones it works in.

Example: { "version": 1, "label": "Unit tests", "goal": "Make the failing unit tests pass, without changing what they check.", "check": "pnpm test", "until": "# failed = 0", "every": null, "rounds": 20, "hours": 4, "dollars": 10, "mode": "acceptEdits", "isolated": true }`

/** The loops I keep, given to Dave. */
export const LoopCraft = Layer.effectDiscard(
  Effect.gen(function* () {
    const files = yield* LoopFiles
    yield* (yield* Crafts).register({
      name: "loop",
      description:
        "Claude starts over on one goal until a check says it is done: failing tests, a number to bring down.",
      folder: files.folder,
      files: "<name>.json",
      reference: Effect.succeed(REFERENCE),
      list: Effect.map(files.current, (all) =>
        all.map(({ name, document, issues }) => ({
          name,
          label: document?.label.trim() || name,
          ...(document === null ? {} : { description: document.goal }),
          problems: problemsForModel(issues),
          route: `/p/${LoopsPlugin.id}/l/${name}`,
        })),
      ),
      remove: (name) =>
        Effect.gen(function* () {
          const found = (yield* files.current).find((one) => one.name === name)
          if (found === undefined) {
            return yield* new Refused({ message: LoopsMessages.text("refused.unknown", { name }) })
          }
          yield* files.remove(name, found.digest)
        }),
    })
  }),
)
