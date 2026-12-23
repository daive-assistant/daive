import { type EventKind, literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { WorkflowsMessages } from "../messages.ts"
import { adviceOf, issuesOf } from "./check.ts"
import type { Given, Step, WorkflowDocument } from "./document.ts"
import { catalog, FINDING, input, MR } from "./testFixtures.ts"

const doc = (
  steps: ReadonlyArray<Step>,
  more: Partial<WorkflowDocument> = {},
): WorkflowDocument => ({
  version: 1,
  label: "Test",
  bindings: [{ kind: MR }],
  steps,
  ...more,
})

const review: Step = { id: "review", kind: "action", action: "agent:review" }
const fix = (findings: string): Step => ({
  id: "fix",
  kind: "action",
  action: "agent:fix-findings",
  inputs: { findings },
})
const post: Step = {
  id: "post",
  kind: "function",
  function: "gitlab.post_review",
  inputs: { comments: "{{ review.findings }}" },
}

/** The advice about `document`: its step, and what it says. */
const advice = (document: WorkflowDocument) =>
  adviceOf(document, catalog).map((one) => [one.step, one.text])

/** The codes of the issues of `document`, by place. */
const issues = (document: WorkflowDocument, name = "test") =>
  issuesOf(name, document, catalog).map((one) => [one.code.replace("workflows.issue.", ""), one.at])

const codes = (document: WorkflowDocument, name = "test") =>
  issues(document, name).map(([code]) => code)

describe("a step that records an event of mine", () => {
  const events: ReadonlyArray<EventKind> = [
    {
      name: "custom.build_finished",
      owner: "custom",
      label: literal("Build finished"),
      description: "",
      data: { record: { branch: "string", failures: "number" }, required: ["branch"] },
      version: 1,
    },
  ]
  const problems = (event: string, inputs?: { readonly [name: string]: Given }) =>
    issuesOf(
      "test",
      doc([{ id: "tell", kind: "event", event, ...(inputs === undefined ? {} : { inputs }) }]),
      { ...catalog, events },
    ).map((one) => [one.code.replace("workflows.issue.", ""), one.at])

  it("is right with its required fields, by its name or its whole name", () => {
    expect(problems("custom.build_finished", { branch: "main" })).toEqual([])
    expect(problems("build_finished", { branch: "main", failures: 2 })).toEqual([])
  })

  it("names an event I declared, with its fields only", () => {
    expect(problems("")).toEqual([["eventEmpty", "steps.0.event"]])
    expect(problems("custom.gone")).toEqual([["eventGone", "steps.0.event"]])
    expect(problems("custom.build_finished", { other: 1 })).toEqual([
      ["inputMissing", "steps.0.inputs.branch"],
      ["eventField", "steps.0.inputs.other"],
    ])
  })
})

/** `fix-until-green`, whose conditions read in the grammar of the catalog. */
const fixUntilGreen = doc(
  [
    review,
    {
      id: "green",
      kind: "repeat",
      until: "ci.pipeline:success",
      upTo: 3,
      steps: [
        {
          id: "fix",
          kind: "action",
          action: "agent:fix-findings",
          inputs: { findings: "{{ review.findings }}", focus: "{{ input.focus }}" },
        },
        {
          id: "ci",
          kind: "wait",
          until: "target.pipeline:success OR target.pipeline:failed",
          fresh: { field: "pipeline_sha", since: "fix" },
          upTo: "2 hours",
        },
      ],
    },
    post,
  ],
  {
    inputs: [{ name: "focus", type: "string", label: { literal: "What to look at" } }],
    outputs: { posted: "{{ post.posted }}" },
  },
)

describe("issuesOf", () => {
  it("finds nothing wrong with fix-until-green", () => {
    expect(issues(fixUntilGreen)).toEqual([])
    expect(adviceOf(fixUntilGreen, catalog)).toEqual([])
  })

  it("empty: no step, or a block without steps", () => {
    expect(issues(doc([]))).toEqual([["empty", "steps"]])
    expect(
      issues(doc([{ id: "x", kind: "each", of: "{{ review.findings }}", steps: [] }])),
    ).toContainEqual(["empty", "steps.0.steps"])
  })

  it("conditionEmpty: an If, a Repeat or a Wait until that would hold at once", () => {
    const empty = doc([
      { id: "a", kind: "if", cases: [{ when: " ", steps: [review] }] },
      { id: "b", kind: "repeat", until: "", upTo: 2, steps: [{ ...review, id: "again" }] },
      { id: "c", kind: "wait", until: "", upTo: "2 hours" },
    ])
    expect(issues(empty)).toEqual([
      ["conditionEmpty", "steps.0.cases.0.when"],
      ["conditionEmpty", "steps.1.until"],
      ["conditionEmpty", "steps.2.until"],
    ])
  })

  it("questionEmpty: a question that asks nothing", () => {
    expect(issues(doc([{ id: "a", kind: "ask", question: " " }]))).toEqual([
      ["questionEmpty", "steps.0.question"],
    ])
  })

  it("fieldTaken, fieldReserved, defaultWrong: the inputs, and the fields of a question", () => {
    const focus = input("focus", "string")
    expect(
      issues(
        doc(
          [
            {
              id: "a",
              kind: "ask",
              question: "Go?",
              fields: [input("choice", "string"), { ...input("n", "number"), default: "three" }],
            },
          ],
          { inputs: [focus, focus] },
        ),
      ),
    ).toEqual([
      ["fieldTaken", "inputs.1.name"],
      ["fieldReserved", "steps.0.fields.0.name"],
      ["defaultWrong", "steps.0.fields.1.default"],
    ])
  })

  it("outputEmpty: an output that reads nothing", () => {
    expect(issues(doc([review], { outputs: { report: "" } }))).toEqual([
      ["outputEmpty", "outputs.report"],
    ])
  })

  it("idTaken: two steps of the same id", () => {
    expect(issues(doc([review, { ...review }]))).toEqual([["idTaken", "steps.1.id"]])
  })

  it("idReserved: a step called as a reference's head", () => {
    expect(issues(doc([{ id: "item", kind: "ask", question: "Go?" }]))).toEqual([
      ["idReserved", "steps.0.id"],
    ])
  })

  it("actionGone: an action not in the project, or a draft, which asks to save it first", () => {
    expect(issues(doc([{ id: "a", kind: "action", action: "agent:missing" }]))).toEqual([
      ["actionGone", "steps.0.action"],
    ])
    const [draft] = issuesOf(
      "test",
      doc([{ id: "a", kind: "action", action: "workflow:draft-1" }]),
      catalog,
    )
    expect(draft?.code).toBe("workflows.issue.actionGone")
    expect(draft?.params).toEqual({ action: "workflow:draft-1", draft: 1 })
    const sentence = WorkflowsMessages.messages.en["issue.actionGone"]({
      action: "workflow:draft-1",
      draft: 1,
    })
    expect(sentence).toContain("Save it first.")
  })

  it("functionGone: a function not in the project", () => {
    expect(issues(doc([{ id: "a", kind: "function", function: "gitlab.nope" }]))).toEqual([
      ["functionGone", "steps.0.function"],
    ])
  })

  it("refUnknown: a reference to nothing", () => {
    expect(issues(doc([review, fix("{{ nothing.here }}")]))).toEqual([
      ["refUnknown", "steps.1.inputs.findings"],
    ])
    expect(issues(doc([review, fix("{{ review.nothing }}")]))).toEqual([
      ["refUnknown", "steps.1.inputs.findings"],
    ])
  })

  it("refLater: a reference to a step done after", () => {
    expect(issues(doc([fix("{{ review.findings }}"), review]))).toEqual([
      ["refLater", "steps.0.inputs.findings"],
    ])
  })

  it("refType: a value of another type than the input takes", () => {
    expect(issues(doc([review, fix("{{ review.report }}")]))).toEqual([
      ["refType", "steps.1.inputs.findings"],
    ])
  })

  it("refMaybe: a value maybe empty given to a required input", () => {
    expect(
      issues(
        doc([
          { id: "check", kind: "if", cases: [{ when: "target.draft", steps: [review] }] },
          fix("{{ review.findings }}"),
        ]),
      ),
    ).toEqual([["refMaybe", "steps.1.inputs.findings"]])
  })

  it("givenWrong: an object or a list typed whole, each problem at its place", () => {
    const given = (findings: Given) => doc([{ ...fix(""), inputs: { findings } } as Step])
    expect(issues(given([{ file: "a.ts", title: "A" }]))).toEqual([])
    expect(issues(given([{ file: "a.ts", title: "A", line: "x" }, { file: "b.ts" }]))).toEqual([
      ["givenWrong", "steps.0.inputs.findings.0.line"],
      ["givenWrong", "steps.0.inputs.findings.1.title"],
    ])
    // What holds a reference is only known when it runs.
    expect(issues(given([{ file: "{{ target.title }}", title: "A", line: "x" }]))).toEqual([])
  })

  it("inputMissing: a required input given nothing", () => {
    expect(issues(doc([{ id: "fix", kind: "action", action: "agent:fix-findings" }]))).toEqual([
      ["inputMissing", "steps.0.inputs.findings"],
    ])
  })

  it("targetKind: an action that does not take the target it is given", () => {
    expect(
      codes(
        doc([
          {
            id: "triage",
            kind: "action",
            action: "agent:triage",
            target: "{{ target }}",
            inputs: { note: "x" },
          },
        ]),
      ),
    ).toEqual(["targetKind"])
  })

  it("whenWrong: a condition that cannot be read", () => {
    expect(
      issues(doc([{ id: "check", kind: "if", cases: [{ when: "nothing:1", steps: [review] }] }])),
    ).toEqual([["whenWrong", "steps.0.cases.0.when"]])
  })

  it("notAList: For each of what is not a list", () => {
    expect(
      issues(
        doc([
          review,
          {
            id: "each",
            kind: "each",
            of: "{{ review.report }}",
            steps: [{ id: "a", kind: "ask", question: "Go?" }],
          },
        ]),
      ),
    ).toEqual([["notAList", "steps.1.of"]])
  })

  it("waitNoTarget: a wait on a state, in a workflow without a target", () => {
    expect(
      codes(
        doc([{ id: "ci", kind: "wait", until: "target.pipeline:success", upTo: "1 hour" }], {
          bindings: [],
        }),
      ),
    ).toEqual(["waitNoTarget"])
  })

  it("waitNoLimit: a wait on a state without Up to, or a wait on nothing", () => {
    expect(issues(doc([{ id: "ci", kind: "wait", until: "target.pipeline:success" }]))).toEqual([
      ["waitNoLimit", "steps.0"],
    ])
    expect(codes(doc([{ id: "ci", kind: "wait" }]))).toEqual(["waitNoLimit"])
  })

  it("freshSince: since a step that is not before the wait in its block", () => {
    expect(
      issues(
        doc([
          {
            id: "ci",
            kind: "wait",
            until: "target.pipeline:success",
            fresh: { field: "pipeline_sha", since: "review" },
            upTo: "1 hour",
          },
          review,
        ]),
      ),
    ).toEqual([["freshSince", "steps.0.fresh.since"]])
  })

  it("retryWrite: a write tried again", () => {
    expect(issues(doc([review, { ...post, retries: 2 } as Step]))).toEqual([
      ["retryWrite", "steps.1.retries"],
    ])
  })

  it("tooMany: more than 100 steps", () => {
    const many = Array.from(
      { length: 101 },
      (_, index): Step => ({ id: `s${index}`, kind: "ask", question: "Go?" }),
    )
    expect(codes(doc(many))).toEqual(["tooMany"])
  })

  it("tooDeep: more than 4 blocks inside each other", () => {
    const nested = (depth: number): Step =>
      depth === 0
        ? { id: "leaf", kind: "ask", question: "Go?" }
        : { id: `r${depth}`, kind: "repeat", until: "turn>1", upTo: 2, steps: [nested(depth - 1)] }
    expect(codes(doc([nested(4)]))).toEqual([])
    expect(issues(doc([nested(5)]))).toEqual([
      ["tooDeep", "steps.0.steps.0.steps.0.steps.0.steps.0"],
    ])
  })

  it("cycle: a workflow that calls itself", () => {
    expect(issues(doc([{ id: "again", kind: "action", action: "workflow:self" }]), "self")).toEqual(
      [["cycle", "steps.0.action"]],
    )
  })

  it("checks the workflow's outputs at the end", () => {
    expect(issues(doc([review], { outputs: { report: "{{ review.nothing }}" } }))).toEqual([
      ["refUnknown", "outputs.report"],
    ])
  })
})

describe("adviceOf", () => {
  it("says when several steps write in the same folder at once", () => {
    expect(
      advice(
        doc([
          {
            id: "both",
            kind: "parallel",
            branches: [
              { label: "One", steps: [review] },
              { label: "Two", steps: [{ ...review, id: "again" }] },
            ],
          },
        ]),
      ),
    ).toEqual([["both", WorkflowsMessages.text("advice.sameFolder")]])
  })

  it("says that a write inside For each asks once per item", () => {
    expect(
      advice(
        doc([
          review,
          { id: "each", kind: "each", of: "{{ review.findings }}", atOnce: 1, steps: [post] },
        ]),
      ),
    ).toEqual([["post", WorkflowsMessages.text("advice.writeInEach")]])
  })

  it("says that a required input reads a field its object may leave out, and stays launchable", () => {
    const team = (required: ReadonlyArray<string>) =>
      doc([fix("{{ input.team.findings }}")], {
        inputs: [
          {
            name: "team",
            label: literal("Team"),
            type: { record: { findings: { list: FINDING } }, required },
          },
        ],
      })
    expect(issues(team([]))).toEqual([])
    expect(advice(team([]))).toEqual([
      [
        "fix",
        WorkflowsMessages.text("advice.refOptional", {
          ref: "input.team.findings",
          input: "findings",
        }),
      ],
    ])
    expect(advice(team(["findings"]))).toEqual([])
  })

  it("says that a write right after a question asks twice", () => {
    expect(advice(doc([review, { id: "sure", kind: "ask", question: "Post?" }, post]))).toEqual([
      ["sure", WorkflowsMessages.text("advice.askedTwice")],
    ])
  })

  it("says that an exclusive workflow for each item on the same target goes one at a time", () => {
    expect(
      advice(
        doc([
          review,
          {
            id: "each",
            kind: "each",
            of: "{{ review.findings }}",
            steps: [{ id: "three", kind: "action", action: "workflow:three-reviewers" }],
          },
        ]),
      ),
    ).toEqual([["three", WorkflowsMessages.text("advice.exclusive")]])
  })
})

describe("a step that goes on in a session", () => {
  const again = (more: Record<string, unknown> = {}): Step =>
    ({
      id: "again",
      kind: "action",
      action: "agent:review",
      session: "review",
      message: "Look again: {{ review.report }}",
      ...more,
    }) as Step

  it("takes the session of an earlier step of the same agent, from a repeat too", () => {
    expect(issues(doc([review, again()]))).toEqual([])
    expect(
      issues(
        doc([
          review,
          {
            id: "turns",
            kind: "repeat",
            until: "review.findings.count<1",
            upTo: 3,
            steps: [again({ message: "Turn {{ turn }}: {{ review.report }}" })],
          },
        ]),
      ),
    ).toEqual([])
  })

  it("refuses a session it cannot take, each time saying why", () => {
    const each: Step = {
      id: "each",
      kind: "each",
      of: "{{ review.findings }}",
      steps: [{ id: "inner", kind: "action", action: "agent:review" }],
    }
    const post: Step = { id: "sure", kind: "ask", question: "Sure?" }
    const three: Step = { id: "three", kind: "action", action: "workflow:three-reviewers" }
    const at = "steps.1.session"
    expect(issues(doc([review, again({ session: "nothing" })]))).toEqual([["sessionGone", at]])
    expect(issues(doc([review, post, again({ session: "sure" })]))).toEqual([
      ["sessionNotAgent", "steps.2.session"],
    ])
    expect(issues(doc([review, three, again({ session: "three" })]))).toEqual([
      ["sessionNotAgent", "steps.2.session"],
    ])
    expect(issues(doc([again({ message: "Look again" }), review]))).toEqual([
      ["sessionLater", "steps.0.session"],
    ])
    expect(issues(doc([review, again({ session: "again" })]))).toEqual([["sessionLater", at]])
    // Beside it, a step of the same turn or item takes it; from outside, there is one per item.
    expect(issues(doc([review, each, again({ session: "inner" })]))).toEqual([
      ["sessionInEach", "steps.2.session"],
    ])
    expect(
      issues(doc([review, { ...each, steps: [...each.steps, again({ session: "inner" })] }])),
    ).toEqual([])
    expect(issues(doc([review, again(), again({ id: "third", session: "again" })]))).toEqual([
      ["sessionOfAnother", "steps.2.session"],
    ])
  })

  it("does not take the session of a branch at work beside it", () => {
    const beside: Step = {
      id: "both",
      kind: "parallel",
      branches: [
        { label: "A", steps: [review] },
        { label: "B", steps: [again({ message: "Look again" })] },
      ],
    }
    expect(issues(doc([beside]))).toEqual([["sessionLater", "steps.0.branches.1.steps.0.session"]])
    expect(issues(doc([beside, again({ id: "after" })])).map(([code]) => code)).toEqual([
      "sessionLater",
    ])
  })

  it("needs a message, the same agent, and neither target nor inputs of its own", () => {
    expect(issues(doc([review, again({ message: undefined })]))).toEqual([
      ["messageMissing", "steps.1.message"],
    ])
    expect(issues(doc([review, again({ message: "  " })]))).toEqual([
      ["messageMissing", "steps.1.message"],
    ])
    expect(issues(doc([review, again({ session: undefined })]))).toEqual([
      ["messageAlone", "steps.1.message"],
    ])
    expect(issues(doc([review, again({ action: "agent:triage" })]))).toEqual([
      ["sessionAction", "steps.1.action"],
    ])
    expect(
      issues(doc([review, again({ target: "{{ target }}", inputs: { focus: "x" } })])),
    ).toEqual([
      ["sessionGiven", "steps.1.target"],
      ["sessionGiven", "steps.1.inputs"],
    ])
    expect(issues(doc([review, again({ message: "{{ nope.x }}" })]))).toEqual([
      ["refUnknown", "steps.1.message"],
    ])
  })

  it("says that a session takes one message at a time", () => {
    const at = (atOnce: number) =>
      advice(
        doc([
          review,
          { id: "each", kind: "each", of: "{{ review.findings }}", atOnce, steps: [again()] },
        ]),
      )
    const said = WorkflowsMessages.text("advice.sessionAtOnce", { step: "review" })
    expect(at(2)).toContainEqual(["again", said])
    expect(at(1)).not.toContainEqual(["again", said])
  })
})

describe("a key no step has", () => {
  it("is a problem at its place, inside blocks too", () => {
    const bogus = { id: "a", kind: "ask", question: "?", zzbogus: 1 } as unknown as Step
    expect(
      issues(doc([bogus, { id: "r", kind: "repeat", until: "a.ok", upTo: 1, steps: [review] }])),
    ).toEqual([["unknownKey", "steps.0.zzbogus"]])
    expect(
      codes(
        doc([
          review,
          { id: "r", kind: "repeat", until: "review.ok", upTo: 1, steps: [bogus], max: 3 } as Step,
        ]),
      ),
    ).toEqual(["unknownKey", "unknownKey"])
  })
})
