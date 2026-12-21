import { assert, describe, it } from "@effect/vitest"
import { claimOf, claimsTestsPass } from "./claims.ts"
import type { ReceiptSignal } from "./Receipt.ts"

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

describe("claimOf", () => {
  const said = "Fixed. All tests pass."

  it("puts the claim beside a conversation without a passing check after its last edit", () => {
    for (const signal of ["stale", "failed", "unchecked", "unclear"] as const) {
      assert.strictEqual(claimOf(said, signal), "testsPass", signal)
    }
  })

  it("says nothing when the fact agrees, or when there is nothing to check", () => {
    for (const signal of ["fresh", "quiet"] as const satisfies ReadonlyArray<ReceiptSignal>) {
      assert.isNull(claimOf(said, signal), signal)
    }
  })

  it("says nothing without a text, or of a text that claims nothing", () => {
    assert.isNull(claimOf(null, "stale"))
    assert.isNull(claimOf("Fixed the rounding.", "stale"))
    assert.isNull(claimOf("The tests should pass now.", "stale"))
  })
})
