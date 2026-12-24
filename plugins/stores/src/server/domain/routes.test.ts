import { assert, it } from "@effect/vitest"
import { itemOfReference, itemRoute } from "./routes.ts"

it("reads an item by its page or by its short reference, and nothing of another service", () => {
  const ada = { store: "contacts", id: "ada" }
  assert.deepStrictEqual(
    itemOfReference(` http://localhost:4000/#${itemRoute("contacts", "ada")} `),
    ada,
  )
  assert.deepStrictEqual(itemOfReference("contacts/ada"), ada)
  assert.isNull(itemOfReference("https://forge.example/contacts/ada"))
  assert.isNull(itemOfReference("Ada Moreau"))
})
