import { type EventKind, literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Result } from "effect"
import { AgentMessages } from "../src/messages.ts"
import {
  type AgentDocument,
  agentIssues,
  decodeDocumentJson,
  isEnvironmentIssue,
  type OfferableAgent,
  SUBSCRIPTION_LIMITS,
  type Subscription,
  subscriptionProblems,
  textOf,
  usableSubscriptions,
} from "../src/shared/index.ts"

const CONFLICTS = "gitlab.merge_request.conflicts"
const PREFIX = `${AgentMessages.namespace}.issue.`

const conflicts: EventKind = {
  name: CONFLICTS,
  owner: "gitlab",
  label: literal("Has conflicts"),
  description: "A merge request conflicts with its target branch.",
  data: { record: { state: { choice: ["opened", "merged"] }, sha: "string" } },
  entity: "gitlab.merge_request",
  version: 1,
}
const pushed: EventKind = {
  name: "custom.pushed",
  owner: "custom",
  label: literal("Pushed"),
  description: "Something was pushed.",
  data: { record: {} },
  version: 1,
}
const KINDS = [conflicts, pushed]

const onMergeRequests = [{ kind: "gitlab.merge_request", role: "mr" }]

const subscription = (more: Partial<Subscription> = {}): Subscription => ({
  on: CONFLICTS,
  say: "{{ target }} now conflicts at {{ at }} ({{ sha }}).",
  offer: "rebase",
  ...more,
})

/** A subscription that offers no agent. */
const unoffered = (more: Partial<Subscription> = {}): Subscription => {
  const { offer: _, ...rest } = subscription(more)
  return rest
}

const agent = (subscriptions?: ReadonlyArray<Subscription>): AgentDocument => ({
  version: 1,
  name: "fix-the-pipeline",
  label: "Fix the pipeline",
  description: "Fixes the pipeline of a merge request.",
  instructions: "Fix it.",
  inputs: [],
  bindings: onMergeRequests,
  ...(subscriptions === undefined ? {} : { subscriptions }),
})

const AGENTS: ReadonlyArray<OfferableAgent> = [
  { name: "fix-the-pipeline", bindings: onMergeRequests },
  { name: "rebase", bindings: onMergeRequests },
  { name: "anywhere", bindings: [{ kind: "*", role: "target" }] },
  { name: "on-workspace", bindings: [] },
]

const located = (issues: ReadonlyArray<{ readonly at?: string; readonly code: string }>) =>
  issues.map((issue) => `${issue.at}:${issue.code.replace(PREFIX, "")}`)

describe("a file without subscriptions", () => {
  it("reads and writes as before", () => {
    const json = JSON.parse(textOf(agent()))
    assert.isFalse("subscriptions" in json)
    const read = decodeDocumentJson(json)
    assert.isTrue(Result.isSuccess(read))
    assert.deepStrictEqual(agentIssues(agent()), [])
    assert.deepStrictEqual(subscriptionProblems(agent(), AGENTS, KINDS), [])
    assert.deepStrictEqual(usableSubscriptions(agent(), AGENTS, KINDS), [])
  })

  it("keeps its subscriptions through a write and a read", () => {
    const document = agent([subscription({ where: "state:opened" })])
    const read = decodeDocumentJson(JSON.parse(textOf(document)))
    assert.deepStrictEqual(Result.isSuccess(read) ? read.success : null, document)
  })
})

describe("agentIssues of subscriptions", () => {
  it("says what is wrong with their shape", () => {
    assert.deepStrictEqual(
      located(
        agentIssues(
          agent([
            subscription({ say: " ", offer: "on-workspace" }),
            subscription({ say: "x".repeat(SUBSCRIPTION_LIMITS.say + 1), offer: "anywhere" }),
            subscription(),
            subscription({ say: "Another text, same pair." }),
            unoffered(),
          ]),
        ),
      ),
      [
        "subscriptions.0.say:subscriptionSayEmpty",
        "subscriptions.1.say:subscriptionSayTooLong",
        "subscriptions.3.on:subscriptionDuplicate",
      ],
    )
  })

  it("takes eight at most", () => {
    const many = Array.from({ length: 9 }, (_, n) => subscription({ offer: `agent-${n}` }))
    assert.deepStrictEqual(located(agentIssues(agent(many))), [
      "subscriptions:subscriptionsTooMany",
    ])
  })
})

describe("subscriptionProblems", () => {
  const problems = (one: Subscription, document = agent([one])) =>
    located(subscriptionProblems(document, AGENTS, KINDS))

  it("finds none in a subscription the project makes sense of", () => {
    assert.deepStrictEqual(problems(subscription()), [])
    assert.deepStrictEqual(problems(subscription({ offer: "anywhere", where: "state:opened" })), [])
    assert.deepStrictEqual(problems(unoffered()), [])
  })

  it("finds an event no plugin declares, or one not about a kind it is bound to", () => {
    assert.deepStrictEqual(
      problems(subscription({ on: "gitlab.merge_request.gone", say: "Gone." })),
      ["subscriptions.0.on:subscriptionEventUnknown"],
    )
    assert.deepStrictEqual(problems(unoffered({ on: "custom.pushed", say: "Pushed." })), [
      "subscriptions.0.on:subscriptionEventUnbound",
    ])
    const onWorkspace = { ...agent([subscription()]), bindings: [] }
    assert.deepStrictEqual(problems(subscription(), onWorkspace), [
      "subscriptions.0.on:subscriptionEventUnbound",
    ])
  })

  it("finds a placeholder the event does not have, and a filter that does not read", () => {
    assert.deepStrictEqual(problems(subscription({ say: "{{ title }} conflicts." })), [
      "subscriptions.0.say:subscriptionPlaceholder",
    ])
    assert.deepStrictEqual(problems(subscription({ where: "sha:abc" })), [
      "subscriptions.0.where:subscriptionFilter",
    ])
    assert.deepStrictEqual(problems(subscription({ where: "(state:opened" })), [
      "subscriptions.0.where:subscriptionFilter",
    ])
  })

  it("finds an offered agent that does not exist, is itself, or does not take the target", () => {
    assert.deepStrictEqual(problems(subscription({ offer: "nobody" })), [
      "subscriptions.0.offer:subscriptionOfferUnknown",
    ])
    assert.deepStrictEqual(problems(subscription({ offer: "fix-the-pipeline" })), [
      "subscriptions.0.offer:subscriptionOfferSelf",
    ])
    assert.deepStrictEqual(problems(subscription({ offer: "on-workspace" })), [
      "subscriptions.0.offer:subscriptionOfferUnbound",
    ])
  })

  it("never stands in the way of a save", () => {
    const issues = subscriptionProblems(
      agent([subscription({ offer: "nobody", where: "(", say: "{{ title }}" })]),
      AGENTS,
      KINDS,
    )
    assert.isTrue(issues.length > 0)
    assert.isTrue(issues.every(isEnvironmentIssue))
  })
})

describe("usableSubscriptions", () => {
  it("cuts a subscription with a problem alone; the agent keeps the others", () => {
    const fine = subscription()
    const document = agent([
      subscription({ offer: "nobody" }),
      fine,
      subscription({ say: "Again." }),
      subscription({ say: "", offer: "anywhere" }),
    ])
    assert.deepStrictEqual(usableSubscriptions(document, AGENTS, KINDS), [fine])
  })
})
