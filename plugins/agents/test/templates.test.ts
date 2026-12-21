import { type EventKind, literal, type Text } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  agentIssues,
  documentOfTemplate,
  type OfferableAgent,
  subscriptionProblems,
  templateOf,
  usableSubscriptions,
} from "../src/shared/index.ts"

const CONFLICTS = "gitlab.merge_request.conflicts"
const render = (text: Text) => ("literal" in text ? text.literal : text.key)

const conflicts: EventKind = {
  name: CONFLICTS,
  owner: "gitlab",
  label: literal("Has conflicts"),
  description: "A merge request conflicts with its target branch.",
  data: { record: { state: { choice: ["opened", "merged"] } } },
  entity: "gitlab.merge_request",
  version: 1,
}

const made = (id: string) => {
  const template = templateOf(id)
  if (template === undefined) throw new Error(`The ${id} template is missing.`)
  return documentOfTemplate(template, render)
}

const fixCi = made("fix-ci")
const rebase = made("rebase")
const offerable = (document: { name: string; bindings?: OfferableAgent["bindings"] }) => ({
  name: document.name,
  bindings: document.bindings ?? [],
})

describe("the template Fix the CI", () => {
  it("listens to the conflicts of its merge request and offers rebase", () => {
    assert.deepStrictEqual(
      fixCi.subscriptions?.map(({ on, offer }) => ({ on, offer })),
      [{ on: CONFLICTS, offer: "rebase" }],
    )
    assert.deepStrictEqual(agentIssues(fixCi), [])
  })

  it("listens when the agent rebase is there, made from the template Rebase", () => {
    const agents = [offerable(fixCi), offerable(rebase)]
    assert.deepStrictEqual(subscriptionProblems(fixCi, agents, [conflicts]), [])
    assert.strictEqual(usableSubscriptions(fixCi, agents, [conflicts]).length, 1)
  })

  it("cuts that event alone when there is no agent rebase, and stays an agent", () => {
    const agents = [offerable(fixCi)]
    assert.strictEqual(subscriptionProblems(fixCi, agents, [conflicts]).length, 1)
    assert.deepStrictEqual(usableSubscriptions(fixCi, agents, [conflicts]), [])
    assert.deepStrictEqual(agentIssues(fixCi), [])
  })
})
