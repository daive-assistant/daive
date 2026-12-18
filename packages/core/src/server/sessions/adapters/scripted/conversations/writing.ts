import { conversation, step } from "@daive/sdk/sandbox"

/**
 * The first answer, four blocks: a paragraph with a link by reference (`[the queue's guide][1]`)
 * whose definition comes at the end, below it; a list; a paragraph; a block of code.
 */
const FIRST = `The test fails because two rounds of the invoice share one clock. When the first round sets the clock to the date of the invoice, the second one reads that date back and believes no time went by, so it books the same line twice. The order in which the rounds run decides whether the test passes, which is why it fails one time in five on a busy machine and never on a quiet one. Nothing in the invoice itself is wrong: the totals are right as soon as each round reads a clock of its own, and the lines it books are the ones the customer bought. I checked it against [the queue's guide][1], which says the same of every job that reads the time: a job that shares a clock with another one cannot tell its own time from the other's, and the guide asks each job to make its own.

- \`rounds.ts\` builds every round with the clock it was given, and the test gives the same one to both rounds, so the second round starts where the first one stopped;
- \`invoice.test.ts\` sets that clock once, before the two rounds start, and never again, which hides the problem as long as the rounds run one after the other;
- the second round reads the date the first one wrote, and books the line again, because its own date did not move and it believes the line was never booked;
- the retries of the queue are not involved: the test fails the same way with the retries turned off, and the retry of a round reads the same shared clock.

The fix gives each round its own clock, set from the date of the invoice, so that the order of the rounds no longer matters and a retry reads the same date as the round it retries. Before I change anything, I run the failing test on its own, with the verbose reporter, to see it fail for the reason I think and not for another one that would hide behind it:

\`\`\`sh
pnpm vitest run test/invoice.test.ts --reporter verbose
\`\`\`

[1]: https://example.com/guides/queue#clocks
`

/** The second answer, four blocks: a paragraph, a table, a numbered list, a block of code. */
const SECOND = `It fails as expected, on the second round only, with six lines where three were booked: the first round is right, and the second one books again what the first one booked. The retry of the second round does the same, since it reads the clock the first round moved. Here is what each round reads today, and what it should read once each has its own clock, with the lines it books in both cases; the totals of the invoice follow the lines, so they double in the same rounds, and the reminder sent the next morning quotes the doubled total to the customer, which is how the problem was first seen:

| Round | Clock today | Clock after the fix | Lines booked today | Lines booked after |
| --- | --- | --- | --- | --- |
| First | the date of the invoice | the date of the invoice | 3 | 3 |
| Second | the date the first round wrote | the date of the invoice | 6 | 3 |
| Retry of the second | the date the first round wrote | the date of the invoice | 6 | 3 |

1. \`rounds.ts\` takes a function that makes a clock, rather than a clock, and calls it once per round, so that no two rounds ever hold the same one;
2. \`invoice.test.ts\` passes a function that sets each new clock to the date of the invoice, which is what the test meant from the start;
3. the two other callers of \`rounds.ts\`, the export of the invoices and the reminder, pass the system clock as they did, wrapped in the same function, so they behave as before;
4. nothing else reads the clock of a round: I searched for every \`round.clock\` and found these three callers only. Here is the first file, as it reads after the change:

\`\`\`ts
export const roundsOf = (invoice: Invoice, clockOf: () => Clock): ReadonlyArray<Round> =>
  invoice.parts.map((part, index) => {
    const clock = clockOf()
    clock.set(invoice.date)
    return { index, part, clock, lines: linesOf(part, clock) }
  })
\`\`\`
`

/** The third answer, four blocks: a paragraph, a block of code, a list, a paragraph. */
const THIRD = `And the test, which now builds each round from a clock of its own. The assertion does not change: it was right from the start, and the setup was not. I kept the name of the test, and only said in it what it checks now, so that whoever reads it later knows that the order of the rounds is the point of it, and does not take it for a test of the totals alone. The fixed clock is the helper the other tests of the module already use, so the test reads like its neighbours and needs nothing new:

\`\`\`ts
it("books each line once, whatever the order of the rounds", () => {
  const rounds = roundsOf(invoice, () => fixedClock(invoice.date))
  expect(rounds.flatMap((round) => round.lines)).toHaveLength(3)
})
\`\`\`

- fifty runs in a row, under load, pass fifty times, where one in five failed before the change;
- the whole suite of the invoices passes, in 1.4 seconds, as it did before the change;
- the export and the reminder behave as they did: their tests read the system clock, and none of them changed;
- the type checker and the linter pass on the two files, and the diff holds nothing but the clock: no line moved for its own sake, and the comments of the module still say what it does.

Two things are left for you to decide. The first is whether the export of the invoices should also take a function that makes a clock: it reads the time once today, so it does not need it, but the three callers would then read the same way. The second is the name: \`clockOf\` says what it gives, and \`makeClock\` would say what it does; I kept \`clockOf\`, as the other factories of the module are named that way. Neither choice changes what the invoices hold, so both can wait for a change of their own. That is all: the flaky test is fixed, the change is in two files, and nothing else moved.
`

/**
 * What the Devtools' tab "Speed" and `pnpm bench` play in three sessions at once: one answer of
 * twelve blocks of Markdown (lists, a table, three blocks of code, a link whose definition comes
 * further down), about 6 000 characters, streamed in three parts around two tools. Each message
 * plays it again. A measure, never a check of a behaviour.
 */
export const writing = conversation("writing", {
  turns: [
    [
      step.think("The test is flaky: two rounds of the invoice may share one clock."),
      step.say(FIRST),
      step.tool({
        tool: "Bash",
        input: {
          command: "pnpm vitest run test/invoice.test.ts --reporter verbose",
          description: "Run the failing test",
        },
        result:
          " FAIL test/invoice.test.ts > books each line once\nExpected 3 lines, got 6\n\n Test Files  1 failed (1)\n      Tests  1 failed (1)",
      }),
      step.say(SECOND),
      step.tool({
        tool: "Edit",
        input: {
          file_path: "src/rounds.ts",
          old_string: "export const roundsOf = (invoice: Invoice, clock: Clock)",
          new_string: "export const roundsOf = (invoice: Invoice, clockOf: () => Clock)",
        },
        result: "The file src/rounds.ts has been updated successfully.",
      }),
      step.say(THIRD),
    ],
  ],
})
