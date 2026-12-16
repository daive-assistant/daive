import { conversation, step } from "@daive/sdk/sandbox"

/**
 * Claude asks one permission and waits (a session left waiting for the person): a Bash
 * command to run the linter. Each branch says what was decided.
 */
export const asksPermission = conversation("asks-permission", {
  turns: [
    [
      step.say("I run the linter before proposing anything."),
      step.askPermission({
        tool: "Bash",
        input: { command: "pnpm lint", description: "Run the linter" },
        allowed: [
          step.tool({
            tool: "Bash",
            input: { command: "pnpm lint", description: "Run the linter" },
            result: "Checked 412 files in 1.2s. No fixes applied.",
          }),
          step.say("The linter finds nothing."),
        ],
        denied: [step.say("All right, I run nothing.")],
      }),
    ],
  ],
})
