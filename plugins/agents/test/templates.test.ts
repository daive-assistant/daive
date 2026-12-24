import { type EventKind, literal, type Text } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  agentIssues,
  availableTemplates,
  documentOfTemplate,
  GITHUB,
  GITLAB,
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

describe("the templates about a change under review", () => {
  const kinds = ["workspace", "worktree"]
  const idsFor = (...more: ReadonlyArray<string>) =>
    availableTemplates([...kinds, ...more], []).map((one) => one.id)

  it("are GitLab's as they always were, GitHub's in its own words, or both", () => {
    assert.deepStrictEqual(idsFor(), ["implement"])
    assert.deepStrictEqual(idsFor(GITLAB.kind), [
      "review",
      "fix-ci",
      "address-threads",
      "implement",
      "rebase",
    ])
    assert.deepStrictEqual(idsFor(GITHUB.kind), [
      "review-pull-request",
      "fix-ci-pull-request",
      "address-threads-pull-request",
      "implement",
      "rebase-pull-request",
    ])
    assert.lengthOf(idsFor(GITLAB.kind, GITHUB.kind), 9)
  })

  it("name one forge only: its kind, stages, event and operations", () => {
    for (const template of availableTemplates([...kinds, GITHUB.kind], [])) {
      const document = documentOfTemplate(template, render)
      assert.deepStrictEqual(agentIssues(document), [], template.id)
      const { template: _, name: __, ...rest } = document
      const text = JSON.stringify({ ...rest, instructions: document.instructions })
      assert.notMatch(text, /gitlab|merge.request|pipeline/i, template.id)
    }
    const fix = made("fix-ci-pull-request")
    assert.include(fix.instructions, "The checks of {{ pr }} failed on branch {{ branch }}.")
    assert.deepStrictEqual(
      fix.subscriptions?.map(({ on, offer }) => ({ on, offer })),
      [{ on: "github.pull_request.conflicts", offer: "rebase-pull-request" }],
    )
  })
})
