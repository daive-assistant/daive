import { conversation, step } from "@daive/sdk/sandbox"

/**
 * Claude asks: a Bash permission (allowed once), a second one whose "always" is scoped to
 * `npm test`, a question with a multiple choice, then a plan to approve. Each branch says what
 * was decided, so that a test can follow it.
 */
export const asks = conversation("asks", {
  turns: [
    [
      step.say("I check the state of the repository before touching anything."),
      step.askPermission({
        tool: "Bash",
        input: { command: "git status --short", description: "Show the working tree status" },
        allowed: [
          step.tool({
            tool: "Bash",
            input: { command: "git status --short", description: "Show the working tree status" },
            result: " M src/app.ts\n?? notes/",
          }),
          step.say("One modified file, an untracked notes folder."),
        ],
        denied: [step.say("All right, I run nothing.")],
      }),
      step.askPermission({
        tool: "Bash",
        input: { command: "npm test -- --run", description: "Run the test suite" },
        allowed: [
          step.tool({
            tool: "Bash",
            input: { command: "npm test -- --run", description: "Run the test suite" },
            result: " Test Files  14 passed (14)\n      Tests  112 passed (112)",
          }),
          step.say("The 112 tests pass."),
        ],
        denied: [step.say("I leave the tests aside.")],
      }),
      step.askQuestion(
        [
          {
            question: "Which branch should I start from?",
            header: "Base",
            options: [
              {
                label: "main",
                description: "The default branch",
              },
              {
                label: "develop",
                description: "Ongoing integration",
              },
              {
                label: "release/2.4",
                description: "The release under test",
              },
            ],
          },
          {
            question: "What should I include in the merge request?",
            header: "Content",
            multiSelect: true,
            options: [{ label: "Tests" }, { label: "Docs" }, { label: "Changelog" }],
          },
        ],
        [step.say("Noted: {answers}.")],
      ),
      step.proposePlan({
        plan: "## Plan\n\n1. Create the branch `fix/rounding` from the chosen base.\n2. Fix the rounding in `src/billing/invoice.ts`.\n3. Add a 40-line test.\n4. Open the merge request.",
        approved: [step.say("Plan approved: I start with the branch.")],
        keepPlanning: [step.say("All right, I rework the plan. What is wrong with it?")],
      }),
    ],
    [step.say("Got it.")],
  ],
})
