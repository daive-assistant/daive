import { conversation, step } from "@daive/sdk/sandbox"

/** What `src/billing/invoice.ts` holds before the fix, as Read shows a file. */
const BEFORE = [
  "export interface Line {",
  "  readonly unitPrice: number",
  "  readonly quantity: number",
  "}",
  "",
  "export const VAT = 0.2",
  "",
  "/** The total of an invoice, VAT included, in cents. */",
  "export const total = (lines: ReadonlyArray<Line>): number => {",
  "  const net = lines.reduce((sum, line) => sum + Math.round(line.unitPrice * line.quantity), 0)",
  "  return Math.round(net * (1 + VAT))",
  "}",
]

const numbered = (lines: ReadonlyArray<string>) =>
  lines.map((line, index) => `${String(index + 1).padStart(6)}\t${line}`).join("\n")

const OLD =
  "  const net = lines.reduce((sum, line) => sum + Math.round(line.unitPrice * line.quantity), 0)"
const NEW = "  const net = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)"

/**
 * A session that works: Claude reads, edits a file, runs the tests and says what it did,
 * with thinking, todos and a diff. Its turn lasts long enough, at the sandbox's pace, to queue a
 * message and stop it. The next message gets a short answer.
 */
export const editAndTest = conversation("edit-and-test", {
  turns: [
    [
      step.think(
        "The invoice rounds each line before applying VAT: over many lines, the gap adds up. I need to see the code first, then the tests.",
      ),
      step.say("First I look at how the invoice total is computed."),
      step.todos([
        {
          content: "Read the total computation",
          status: "in_progress",
        },
        { content: "Fix the rounding", status: "pending" },
        { content: "Run the tests", status: "pending" },
      ]),
      step.tool({
        tool: "Read",
        input: { file_path: "src/billing/invoice.ts" },
        result: numbered(BEFORE),
      }),
      step.tool({
        tool: "Grep",
        input: { pattern: "total\\(", path: "src", output_mode: "content" },
        result:
          "src/billing/invoice.ts:9:export const total = (lines: ReadonlyArray<Line>): number => {\nsrc/billing/invoice.test.ts:12:    expect(total(lines)).toBe(1207)\nsrc/api/invoices.ts:31:  amount: total(invoice.lines),",
      }),
      step.say(
        "Each line is rounded **before** VAT, so the gap grows with the number of lines. I round once, at the end.",
      ),
      step.todos([
        {
          content: "Read the total computation",
          status: "completed",
        },
        { content: "Fix the rounding", status: "in_progress" },
        { content: "Run the tests", status: "pending" },
      ]),
      step.tool({
        tool: "Edit",
        input: { file_path: "src/billing/invoice.ts", old_string: OLD, new_string: NEW },
        result: "The file src/billing/invoice.ts has been updated successfully.",
      }),
      step.todos([
        {
          content: "Read the total computation",
          status: "completed",
        },
        { content: "Fix the rounding", status: "completed" },
        { content: "Run the tests", status: "in_progress" },
      ]),
      step.tool({
        tool: "Bash",
        input: { command: "npm test -- billing", description: "Run the billing tests" },
        result:
          "> api@1.4.0 test\n> vitest run billing\n\n ✓ src/billing/invoice.test.ts (6 tests) 12ms\n ✓ src/billing/credit.test.ts (3 tests) 4ms\n\n Test Files  2 passed (2)\n      Tests  9 passed (9)",
      }),
      step.todos([
        {
          content: "Read the total computation",
          status: "completed",
        },
        { content: "Fix the rounding", status: "completed" },
        { content: "Run the tests", status: "completed" },
      ]),
      step.say(
        "Fixed.\n\n- `src/billing/invoice.ts`: the total rounds once, after VAT.\n- The 9 billing tests pass.\n\nAn invoice of 40 lines at €0.333 gave €16.00; it now gives €15.98.",
      ),
    ],
    [step.say("Noted. I changed nothing else: tell me if I should also add a test for 40 lines.")],
  ],
})
