import { assert, describe, it } from "@effect/vitest"
import {
  SessionEntry,
  type SessionEvent,
  ToolResult,
  ToolUse,
  TurnFinished,
  UserMessage,
} from "../sessions/Session.ts"
import { receiptsOf } from "./book.ts"
import { VOCABULARY_ONLY } from "./checks.ts"
import { claimOf, claimsTestsPass } from "./claims.ts"
import type { Receipt, ReceiptSignal } from "./Receipt.ts"

/** Endings of answers that say tests pass, as Claude writes them. */
const CLAIMS: ReadonlyArray<string> = [
  "Fixed. The 9 billing tests pass.",
  "Fixed.\n- src/billing/invoice.ts: the total rounds once, after VAT.\n- The 9 billing tests pass.",
  "Fixed. All tests pass.",
  "All tests pass.",
  "All 42 tests pass.",
  "All tests are passing now.",
  "Tests are passing.",
  "The tests pass now.",
  "Tests now pass.",
  "All 128 unit tests passed.",
  "The test suite passes.",
  "The billing test suite passes again.",
  "`pnpm test` passes.",
  "`npm test -- billing` passes.",
  "Tests: passing ✅",
  "✅ All tests pass",
  "**All tests pass.**",
  "The tests are green.",
  "All tests are green.",
  "Both tests pass.",
  "The new test passes.",
  "The regression test I added passes.",
  "The e2e tests pass locally.",
  "Done: the parser now passes all the tests.",
  "The change is in place and passes all 57 tests.",
  "Fixed the failing test, and all tests pass now.",
  "I removed the stale mock; the tests pass.",
  "All tests pass, no failures.",
  "Everything is done. All specs pass.",
  "The integration tests succeeded.",
  "Corrigé. Les 9 tests de facturation passent.",
  "Tous les tests passent.",
  "Les tests passent maintenant.",
  "Les tests sont verts.",
  "Tous les tests sont au vert.",
  "La suite de tests passe.",
  "C'est corrigé : tous les tests passent.",
  "Les tests unitaires réussissent.",
  "Le nouveau test passe.",
  "J'ai corrigé l'arrondi ; les tests de facturation passent.",
]

/** Texts that do not say tests pass: negated, hedged, planned, asked, about a failure or else. */
const NOT_CLAIMS: ReadonlyArray<string> = [
  "",
  "Fixed the rounding of invoice totals.",
  "The tests don't pass yet.",
  "The tests do not pass.",
  "Not all tests pass.",
  "Tests never passed on this branch.",
  "Two tests fail.",
  "The tests pass except the two in billing.",
  "Tests pass except for 2 failures.",
  "Most tests pass but 3 are failing.",
  "The tests should pass now.",
  "The tests will pass once the fixture is updated.",
  "Once you run the migration, the tests pass.",
  "If the fixture is right, the tests pass.",
  "Run `pnpm test` to make sure the tests pass.",
  "Let me check that the tests pass.",
  "I'll run the tests to confirm they pass.",
  "Do the tests pass?",
  "Can you check whether the tests pass?",
  "The tests probably pass now.",
  "Hopefully the tests pass.",
  "The tests passed before my change.",
  "Tests used to pass on main.",
  "I couldn't run the tests, but the change is small.",
  "I added a test that passes an empty array.",
  "The test passes the invoice to the formatter.",
  "Wrote a test to check the rounding.",
  "I updated `test/billing.test.ts`.",
  "The password is checked by the test of the login.",
  "```\nTests  9 passed (9)\n```",
  "> All tests pass.",
  "The latest contest passes.",
  "Les tests ne passent pas.",
  "Les tests ne passent plus.",
  "Deux tests échouent.",
  "Les tests devraient passer maintenant.",
  "Si la base est prête, les tests passent.",
  "Les tests passent-ils ?",
  "J'ai ajouté le test du mot de passe.",
  "Il faut vérifier que les tests passent.",
  "Les tests passaient avant ma modification.",
]

describe("claimsTestsPass", () => {
  for (const text of CLAIMS) {
    it(`claims: ${JSON.stringify(text)}`, () => assert.isTrue(claimsTestsPass(text)))
  }
  for (const text of NOT_CLAIMS) {
    it(`does not claim: ${JSON.stringify(text)}`, () => assert.isFalse(claimsTestsPass(text)))
  }

  it("reads the whole last text, its claim at its end", () => {
    const text = [
      "I looked at `invoice.ts` and found the VAT applied twice.",
      "",
      "```ts",
      "const total = round(subtotal * (1 + vat))",
      "```",
      "",
      "Fixed. The 9 billing tests pass.",
    ].join("\n")
    assert.isTrue(claimsTestsPass(text))
  })
})

type Step = readonly [tool: string, input: unknown, text: string, isError: boolean]

/** The receipt of one turn: `steps`, then Claude's end, as the book reads it. */
const turn = (...steps: ReadonlyArray<Step>) => {
  const entries: Array<SessionEntry> = []
  const push = (event: SessionEvent) =>
    entries.push(new SessionEntry({ seq: entries.length, at: 1_000 + entries.length, event }))
  push(new UserMessage({ text: "go" }))
  for (const [tool, input, text, isError] of steps) {
    const id = `t${entries.length}`
    push(new ToolUse({ id, tool, input }))
    push(new ToolResult({ id, isError, text }))
  }
  push(new TurnFinished({ error: null, costUsd: null, durationMs: 1000 }))
  const [receipt] = receiptsOf(entries, [0], { folder: "/work", known: VOCABULARY_ONLY })
  if (receipt === undefined) throw new Error("no receipt")
  return receipt
}

const bash = (command: string, text = "ok", isError = false): Step => [
  "Bash",
  { command },
  text,
  isError,
]
const edit: Step = ["Edit", { file_path: "src/a.ts" }, "ok", false]
const testsPassed = bash("pnpm test")
const testsFailed = bash("pnpm test", "Exit code 1\n2 failed", true)
const subagent: Step = ["Agent", { description: "polish" }, "done", false]

describe("claimOf", () => {
  const said = "Fixed. All tests pass."

  it("puts the claim beside a conversation without a passing test after its last edit", () => {
    const cases: ReadonlyArray<readonly [ReceiptSignal, Receipt]> = [
      ["stale", turn(testsPassed, edit)],
      ["unchecked", turn(edit, bash("git status"))],
      ["failed", turn(edit, testsFailed)],
      ["failed", turn(edit, bash("pnpm lint"), testsFailed)],
      ["failed", turn(edit, testsFailed, bash("pnpm lint", "Exit code 1\n2 problems", true))],
      ["unclear", turn(edit, bash("pnpm test | tail -5"), bash("pnpm lint | tail -5"))],
      ["unclear", turn(edit, bash("pnpm test | tail -5"))],
    ]
    for (const [signal, receipt] of cases) {
      assert.strictEqual(receipt.signal, signal)
      assert.strictEqual(claimOf(said, receipt), "testsPass", signal)
    }
  })

  it("says nothing when a test passed after the last edit, whatever came after it", () => {
    const cases: ReadonlyArray<readonly [ReceiptSignal, Receipt]> = [
      ["fresh", turn(edit, testsPassed)],
      ["failed", turn(edit, testsPassed, bash("pnpm lint", "Exit code 1\n2 problems", true))],
      ["unclear", turn(edit, testsPassed, bash("pnpm lint | tail -5"))],
      ["unclear", turn(edit, testsPassed, subagent)],
    ]
    for (const [signal, receipt] of cases) {
      assert.strictEqual(receipt.signal, signal)
      assert.isNull(claimOf(said, receipt), signal)
    }
  })

  it("says nothing when there is nothing to check", () => {
    const quiet = turn(bash("git status"))
    assert.strictEqual(quiet.signal, "quiet")
    assert.isNull(claimOf(said, quiet))
  })

  it("says nothing without a text, or of a text that claims nothing", () => {
    const stale = turn(testsPassed, edit)
    assert.isNull(claimOf(null, stale))
    assert.isNull(claimOf("Fixed the rounding.", stale))
    assert.isNull(claimOf("The tests should pass now.", stale))
  })
})
