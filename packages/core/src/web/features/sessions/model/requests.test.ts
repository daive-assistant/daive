import {
  Allow,
  Answer,
  commandMessageOf,
  Deny,
  type OperationPreview,
  PermissionRequest,
  SessionsMessages,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import type { RequestItem } from "./conversationModel.ts"
import {
  answersOf,
  currentRequestOf,
  grantsOf,
  NO_CHOICE,
  planPartsOf,
  type Question,
  questionsOf,
  requestKindOf,
  requestStateOf,
  requestTimeOf,
  resolutionOf,
  saidByACard,
  toggle,
  typeOther,
} from "./requests.ts"
import { request, session } from "./testing.ts"

const waitingFor = (item: RequestItem, status: "running" | "waiting" | "idle" = "waiting") =>
  session("s", "api", status, { pending: [item.request] })

describe("requestKindOf", () => {
  it("draws a question, a plan, a confirmed call and a permission apart", () => {
    assert.strictEqual(requestKindOf(request("a", "AskUserQuestion", {})), "question")
    assert.strictEqual(requestKindOf(request("b", "ExitPlanMode", {})), "plan")
    assert.strictEqual(requestKindOf(request("c")), "permission")
    const preview: OperationPreview = {
      operation: "test.post_note",
      label: { literal: "Post a note" },
      target: { kind: "mr", id: "team/api!42", label: "team/api!42" },
      text: "LGTM",
      facts: [],
    }
    const confirm = new PermissionRequest({ ...request("d"), preview })
    assert.strictEqual(requestKindOf(confirm), "confirm")
  })

  it("draws a secret apart from a confirmed call, its preview the field's label", () => {
    const preview: OperationPreview = {
      operation: "core.ask_secret",
      label: { literal: "Token" },
      target: null,
      text: null,
      facts: [],
    }
    const secret = new PermissionRequest({
      ...request("e", "mcp__daive__core_ask_secret", { plugin: "acme", name: "token" }),
      preview,
      secret: { owner: "acme", name: "token" },
    })
    assert.strictEqual(requestKindOf(secret), "secret")
    assert.deepStrictEqual(grantsOf(secret), [])
    assert.deepStrictEqual(
      resolutionOf({ request: secret, answer: { allowed: true, decision: new Allow() } }),
      { kind: "allowed", always: [] },
    )
  })
})

describe("requestStateOf", () => {
  const item: RequestItem = { request: request("p"), answer: null }

  it("waits while the session holds it", () => {
    assert.strictEqual(requestStateOf(item, waitingFor(item)), "waiting")
  })

  it("is parked once nobody answered in time", () => {
    const parked = { ...item, request: request("p", "Bash", {}, { parkedAt: 1 }) }
    assert.strictEqual(
      requestStateOf(item, session("s", "api", "waiting", { pending: [parked.request] })),
      "parked",
    )
  })

  it("folds once answered, and closes when nobody did before the answer ended", () => {
    assert.strictEqual(
      requestStateOf(
        { ...item, answer: { allowed: true, decision: new Allow() } },
        waitingFor(item),
      ),
      "answered",
    )
    assert.strictEqual(
      requestStateOf({ ...item, answer: { allowed: false, decision: null } }, waitingFor(item)),
      "closed",
    )
    assert.strictEqual(requestStateOf(item, session("s", "api", "idle")), "closed")
  })

  it("still waits when the session has not told it yet", () => {
    assert.strictEqual(requestStateOf(item, session("s", "api", "running")), "waiting")
  })

  it("reads the request as the session holds it now", () => {
    const now = request("p", "Bash", {}, { parksAt: 5 })
    assert.strictEqual(
      currentRequestOf(item.request, session("s", "api", "waiting", { pending: [now] })),
      now,
    )
    assert.strictEqual(currentRequestOf(item.request, session("s", "api", "idle")), item.request)
  })
})

describe("requestTimeOf", () => {
  const asked = request("p", "Bash", {}, { parksAt: 1_000 })
  const parked = request("p", "Bash", {}, { parkedAt: 1_000 })

  it("tells a card I can still answer when it parks, never that it was set aside", () => {
    assert.deepStrictEqual(requestTimeOf(asked, "waiting", 400), { kind: "parksAt", at: 1_000 })
  })

  it("drops the deadline once it is past and the card still waits for the server's tick", () => {
    assert.isNull(requestTimeOf(asked, "waiting", 1_000))
    assert.isNull(requestTimeOf(asked, "waiting", 1_200))
  })

  it("tells since when once parked, whatever the clock", () => {
    assert.deepStrictEqual(requestTimeOf(parked, "parked", 5_000), {
      kind: "parkedSince",
      at: 1_000,
    })
  })

  it("tells nothing on an answered or closed card", () => {
    assert.isNull(requestTimeOf(asked, "answered", 400))
    assert.isNull(requestTimeOf(asked, "closed", 400))
    assert.isNull(requestTimeOf(parked, "answered", 5_000))
    assert.isNull(requestTimeOf(request("p"), "waiting", 400))
  })
})

describe("grantsOf", () => {
  it("offers 'always' for a permission only", () => {
    assert.deepStrictEqual(grantsOf(request("a", "Bash", {}, { grants: ["Bash(npm test:*)"] })), [
      "Bash(npm test:*)",
    ])
    assert.deepStrictEqual(grantsOf(request("b", "AskUserQuestion", {}, { grants: ["x"] })), [])
    assert.deepStrictEqual(grantsOf(request("c")), [])
  })
})

describe("resolutionOf", () => {
  const permission = request("a", "Bash", {}, { grants: ["Bash(npm test:*)"] })

  it("tells allowed, always allowed and denied with the reason", () => {
    assert.deepStrictEqual(
      resolutionOf({ request: permission, answer: { allowed: true, decision: new Allow() } }),
      { kind: "allowed", always: [] },
    )
    assert.deepStrictEqual(
      resolutionOf({
        request: permission,
        answer: { allowed: true, decision: new Allow({ always: true }) },
      }),
      { kind: "allowed", always: ["Bash(npm test:*)"] },
    )
    assert.deepStrictEqual(
      resolutionOf({
        request: permission,
        answer: { allowed: false, decision: new Deny({ reason: "not on main" }) },
      }),
      { kind: "denied", reason: "not on main" },
    )
  })

  it("tells a call whose command I ran myself, and how it ended", () => {
    const output = commandMessageOf({
      command: "npm test",
      stdout: "",
      stderr: "1 failed\n",
      end: { _tag: "Exited", code: 1 },
    })
    assert.deepStrictEqual(
      resolutionOf({
        request: permission,
        answer: {
          allowed: false,
          decision: new Deny({ reason: `The person ran this command themselves.\n${output}` }),
        },
      }),
      { kind: "ran", end: { _tag: "Exited", code: 1 } },
    )
  })

  it("tells an answered question and an approved plan", () => {
    assert.deepStrictEqual(
      resolutionOf({
        request: request("q", "AskUserQuestion", {}),
        answer: { allowed: true, decision: new Answer({ answers: { Which: "A" } }) },
      }),
      { kind: "answered", answers: ["A"] },
    )
    assert.deepStrictEqual(
      resolutionOf({
        request: request("p", "ExitPlanMode", {}),
        answer: { allowed: true, decision: new Allow() },
      }),
      { kind: "approved" },
    )
  })

  it("closes what nobody answered", () => {
    assert.deepStrictEqual(resolutionOf({ request: permission, answer: null }), { kind: "closed" })
    assert.deepStrictEqual(
      resolutionOf({ request: permission, answer: { allowed: false, decision: null } }),
      { kind: "closed" },
    )
  })
})

describe("questions", () => {
  const input = {
    questions: [
      {
        question: "Which runner?",
        header: "Tests",
        options: [{ label: "vitest", description: "fast" }, { label: "jest" }],
      },
      {
        question: "Which folders?",
        header: "Scope",
        multiSelect: true,
        options: [{ label: "src" }, { label: "test" }, { label: "docs" }],
      },
    ],
  }
  const [single, multiple] = questionsOf(input) as [Question, Question]

  it("reads the questions, their header and their options", () => {
    assert.strictEqual(single.header, "Tests")
    assert.isFalse(single.multiSelect)
    assert.isTrue(multiple.multiSelect)
    assert.deepStrictEqual(single.options, [
      { label: "vitest", description: "fast" },
      { label: "jest", description: "" },
    ])
  })

  it("drops what is not a question", () => {
    assert.deepStrictEqual(questionsOf(null), [])
    assert.deepStrictEqual(questionsOf({ questions: [{ question: 1, options: [] }] }), [])
    assert.deepStrictEqual(questionsOf({ questions: [{ question: "Q", options: [{ x: 1 }] }] }), [
      { question: "Q", header: "", multiSelect: false, options: [] },
    ])
  })

  it("replaces a single choice, and adds or removes in a multiple one", () => {
    const one = toggle(single, toggle(single, NO_CHOICE, "vitest"), "jest")
    assert.deepStrictEqual(one.options, ["jest"])
    assert.deepStrictEqual(toggle(single, one, "jest"), NO_CHOICE)
    const many = toggle(multiple, toggle(multiple, NO_CHOICE, "src"), "test")
    assert.deepStrictEqual(many.options, ["src", "test"])
    assert.deepStrictEqual(toggle(multiple, many, "src").options, ["test"])
  })

  it("takes 'Other' instead of the option for a single choice, besides them for a multiple one", () => {
    assert.deepStrictEqual(typeOther(single, { options: ["jest"], other: "" }, "mocha"), {
      options: [],
      other: "mocha",
    })
    assert.deepStrictEqual(typeOther(multiple, { options: ["src"], other: "" }, "lib"), {
      options: ["src"],
      other: "lib",
    })
  })

  it("answers once every question has one, options in their order", () => {
    assert.isNull(
      answersOf([single, multiple], { "Which runner?": { options: ["vitest"], other: "" } }),
    )
    assert.deepStrictEqual(
      answersOf([single, multiple], {
        "Which runner?": { options: [], other: " mocha " },
        "Which folders?": { options: ["test", "src"], other: "lib" },
      }),
      { "Which runner?": "mocha", "Which folders?": "src, test, lib" },
    )
  })
})

describe("planPartsOf", () => {
  it("lifts a plan's first heading to the card, dropping 'Plan' the card says", () => {
    assert.deepStrictEqual(planPartsOf("## Plan\n\n1. Read\n2. Fix"), {
      title: "",
      body: "1. Read\n2. Fix",
    })
    assert.deepStrictEqual(planPartsOf("# Plan: round the VAT\n- one"), {
      title: "round the VAT",
      body: "- one",
    })
    assert.deepStrictEqual(planPartsOf("\n## Fix the rounding ##\nbody"), {
      title: "Fix the rounding",
      body: "body",
    })
  })

  it("keeps a plan without a heading whole", () => {
    assert.deepStrictEqual(planPartsOf("1. Read\n## Later"), {
      title: "",
      body: "1. Read\n## Later",
    })
  })
})

describe("saidByACard", () => {
  const parked = SessionsMessages.text("parked")
  it("leaves out 'nobody answered in time' while a parked card says it", () => {
    const held = session("s", "api", "waiting", {
      pending: [request("p", "Bash", {}, { parkedAt: 1 })],
    })
    assert.isTrue(saidByACard(parked, held))
    assert.isFalse(saidByACard(parked, session("s", "api", "idle")))
    assert.isFalse(saidByACard(SessionsMessages.text("interruptedByRestart"), held))
    assert.isFalse(saidByACard({ literal: "x" }, held))
  })
})
