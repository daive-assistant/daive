import { conversation, step } from "@daive/sdk/sandbox"

/** The first plan: four steps, the second rounds before VAT. */
export const FIRST_PLAN = [
  "## Plan: fix invoice rounding",
  "",
  "1. Read `total` and its tests.",
  "2. Round each line, then add VAT.",
  "3. Run `pnpm test billing`.",
].join("\n")

/** The second plan, after my notes: the second step rewritten, a test written first. */
export const SECOND_PLAN = [
  "## Plan: fix invoice rounding",
  "",
  "1. Read `total` and its tests.",
  "2. Write the failing test first, with 3 lines at 0.333.",
  "3. Round once, after VAT.",
  "4. Run `pnpm test billing`.",
].join("\n")

/**
 * Claude proposes a plan; kept planning, it proposes a second one, which says what it changed.
 * What the card of the second plan shows of my notes on the first: the diff of the two plans, and
 * what became of each note.
 */
export const planTwice = conversation("plan-twice", {
  turns: [
    [
      step.say("I propose a plan before touching the invoice."),
      step.proposePlan({
        plan: FIRST_PLAN,
        approved: [step.say("Plan approved: I start.")],
        keepPlanning: [
          step.say("I rework the plan with your notes."),
          step.proposePlan({
            plan: SECOND_PLAN,
            approved: [step.say("Plan approved: I write the test first.")],
            keepPlanning: [step.say("All right, tell me what is still wrong.")],
          }),
        ],
      }),
    ],
    [step.say("Got it.")],
  ],
})
