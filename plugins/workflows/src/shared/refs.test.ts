import { type FieldType, literal, parseFilter } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import type { WorkflowDocument } from "./document.ts"
import {
  childTrust,
  EMPTY,
  gathered,
  grammarOf,
  type Known,
  knownAt,
  knownRef,
  lastTurn,
  type Ref,
  readersOf,
  refOf,
  refsIn,
  renameStep,
  resolve,
  sessionsBefore,
  type Trusted,
  valueAt,
  variablesUsed,
  waitGrammarOf,
} from "./refs.ts"
import { catalog, FINDING, input, MR } from "./testFixtures.ts"

const findings = [
  { file: "api.ts", line: 88, title: "Missing null check" },
  { file: "cache.ts", line: 12, title: "Race on the cache" },
]

/** A reader over fixed values by head, the path read with `valueAt`. */
const reader =
  (values: Record<string, Trusted>) =>
  (ref: Ref): Trusted | null => {
    const parts = [ref.head, ...ref.path]
    for (let size = parts.length; size > 0; size--) {
      const found = values[parts.slice(0, size).join(".")]
      if (found !== undefined) {
        return { value: valueAt(found.value, parts.slice(size)), trust: found.trust }
      }
    }
    return null
  }

const read = reader({
  "review.findings": { value: findings, trust: "own" },
  "review.report": { value: "Two problems.", trust: "own" },
  "input.focus": { value: "Tests first", trust: "own" },
  "target.title": { value: "Fix the cache", trust: "team" },
  "other.notes": { value: ["a", "b"], trust: "own" },
})

const known = (all: ReadonlyArray<Known>, ref: string) => all.find((one) => one.ref === ref)

const doc = (steps: WorkflowDocument["steps"], more: Partial<WorkflowDocument> = {}) =>
  ({ version: 1, label: "Test", bindings: [{ kind: MR }], steps, ...more }) as WorkflowDocument

describe("the threads", () => {
  it("(1) a string that is only a reference is the typed value; otherwise text", () => {
    expect(resolve("{{ review.findings }}", read)).toEqual({ value: findings, trust: "own" })
    expect(resolve("  {{review.findings}} ", read).value).toEqual(findings)
    expect(resolve("Focus: {{ input.focus }}, {{ review.report }}", read)).toEqual({
      value: "Focus: Tests first, Two problems.",
      trust: "own",
    })
    expect(resolve("{{ nothing.here }}", read)).toEqual(EMPTY)
    expect(resolve("[{{ nothing.here }}]", read).value).toBe("[]")
    expect(resolve(42, read)).toEqual({ value: 42, trust: "own" })
  })

  it("(2) a reference to a list is spread in an array", () => {
    expect(resolve(["first", "{{ other.notes }}", "last"], read).value).toEqual([
      "first",
      "a",
      "b",
      "last",
    ])
    expect(resolve(["{{ input.focus }}"], read).value).toEqual(["Tests first"])
  })

  it("(3) a dot on a list of records takes that field of each", () => {
    expect(resolve("{{ review.findings.file }}", read).value).toEqual(["api.ts", "cache.ts"])
    expect(resolve("{{ review.findings.count }}", read).value).toBe(2)
    expect(valueAt({ a: { b: 1 } }, ["a", "b"])).toBe(1)
    expect(valueAt({ a: 1 }, ["b"])).toBe(null)
    const all = knownAt(
      doc([
        { id: "review", kind: "action", action: "agent:review" },
        { id: "fix", kind: "action", action: "agent:fix-findings" },
      ]),
      "fix",
      catalog,
    )
    expect(known(all, "review.findings")?.type).toEqual({ list: FINDING })
  })

  it("(3) goes as deep as an object does, lists on the way put together", () => {
    const people = [
      { name: "Ada", home: { city: "London" }, tags: ["a", "b"] },
      { name: "Alan", home: { city: "Wilmslow" }, tags: ["c"] },
    ]
    expect(valueAt(people, ["home", "city"])).toEqual(["London", "Wilmslow"])
    expect(valueAt(people, ["tags"])).toEqual(["a", "b", "c"])
    const all = knownAt(
      doc([{ id: "last", kind: "ask", question: "Done?" }], {
        inputs: [
          input("team", {
            record: {
              lead: {
                record: { name: "string", age: "integer" },
                about: { age: { label: "Age" } },
              },
              people: { list: { record: { tags: { list: "string" } } } },
            },
          }),
        ],
      }),
      "last",
      catalog,
    )
    expect(known(all, "input.team.lead.age")).toMatchObject({
      type: "integer",
      label: "team · lead · Age",
      sure: false,
      optional: true,
      trust: "own",
    })
    const tags = knownRef(all, refOf("input.team.people.tags"))
    expect(tags).toMatchObject({ type: { list: "string" }, sure: false, optional: true })
    expect(knownRef(all, refOf("input.team.nobody"))).toBeNull()
    const grammar = grammarOf(all)
    expect(parseFilter(grammar, "input.team.lead.age>30")._tag).toBe("Ok")
  })

  it("is as sure of a field in an object as each object on the way to it is", () => {
    const team = (required: ReadonlyArray<string>): FieldType => ({
      record: {
        lead: { record: { name: "string", age: "integer" }, required: ["name"] },
        people: { list: { record: { name: "string", age: "integer" }, required: ["name"] } },
      },
      required,
    })
    const sure = (type: FieldType, ref: string) => {
      const last = { id: "last", kind: "ask", question: "Done?" } as const
      const all = knownAt(doc([last], { inputs: [input("team", type)] }), "last", catalog)
      return knownRef(all, refOf(ref))?.sure
    }
    const whole = team(["lead", "people"])
    expect(sure(whole, "input.team.lead.name")).toBe(true)
    expect(sure(whole, "input.team.lead.age")).toBe(false)
    expect(sure(whole, "input.team.people.name")).toBe(true)
    expect(sure(whole, "input.team.people.age")).toBe(false)
    expect(sure(whole, "input.team.people.count")).toBe(true)
    expect(sure(team([]), "input.team.lead.name")).toBe(false)
    expect(sure(team([]), "input.team.people.count")).toBe(false)
  })

  it("(4) an each read from outside is the list of its results; a repeat, its last turn", () => {
    expect(
      gathered([
        { value: ["a"], trust: "own" },
        null,
        { value: "", trust: "outside" },
        { value: ["b", "c"], trust: "team" },
        { value: "d", trust: "own" },
      ]),
    ).toEqual({ value: ["a", "b", "c", "d"], trust: "team" })
    expect(
      lastTurn([
        { value: 1, trust: "own" },
        { value: 2, trust: "team" },
      ]),
    ).toEqual({
      value: 2,
      trust: "team",
    })
    expect(lastTurn([])).toEqual(EMPTY)

    const all = knownAt(
      doc([
        {
          id: "threads",
          kind: "each",
          of: "{{ review.findings }}",
          steps: [{ id: "draft", kind: "action", action: "agent:fix-findings" }],
        },
        {
          id: "green",
          kind: "repeat",
          until: "ci.met",
          upTo: 3,
          steps: [{ id: "ci", kind: "wait", until: "target.pipeline:success", upTo: "2 hours" }],
        },
        { id: "after", kind: "ask", question: "Go?" },
      ]),
      "after",
      catalog,
    )
    expect(known(all, "draft.summary")?.type).toEqual({ list: "string" })
    expect(known(all, "ci.met")?.type).toBe("boolean")
    expect(known(all, "ci.pipeline")?.type).toEqual({ choice: ["running", "success", "failed"] })
  })

  it("(5) every step has ok and error; an ask its choice and fields; a wait met and the target", () => {
    const all = knownAt(
      doc([
        {
          id: "choose",
          kind: "ask",
          question: "Which?",
          choices: [
            { name: "fix", label: "Fix" },
            { name: "skip", label: "Skip" },
          ],
          fields: [{ name: "why", type: "text", label: literal("Why") }],
        },
        { id: "ci", kind: "wait", until: "target.pipeline:success", upTo: "1 hour" },
        { id: "last", kind: "ask", question: "Done?" },
      ]),
      "last",
      catalog,
    )
    expect(known(all, "choose.ok")).toMatchObject({ type: "boolean", sure: true })
    expect(known(all, "choose.error")).toMatchObject({ type: "text", sure: false })
    expect(known(all, "choose.choice")?.type).toEqual({ choice: ["fix", "skip"] })
    expect(known(all, "choose.why")?.type).toBe("text")
    expect(known(all, "ci.met")?.type).toBe("boolean")
    expect(known(all, "ci.pipeline_sha")?.type).toBe("string")
  })

  it("(6) the trust of a value is the lowest of what it mixes", () => {
    expect(resolve("{{ input.focus }} on {{ target.title }}", read).trust).toBe("team")
    expect(resolve({ a: "{{ input.focus }}", b: ["{{ target.title }}"] }, read).trust).toBe("team")
    expect(childTrust("team", true)).toBe("outside")
    expect(childTrust("own", false)).toBe("own")
    const all = knownAt(
      doc([
        { id: "pipe", kind: "function", function: "gitlab.get_pipeline" },
        { id: "next", kind: "ask", question: "Go?" },
      ]),
      "next",
      catalog,
    )
    expect(known(all, "pipe.status")?.trust).toBe("team")
    expect(known(all, "target.title")?.trust).toBe("team")
  })

  it("(7) a step in an if, or that may fail and continue, is maybe empty", () => {
    const all = knownAt(
      doc([
        {
          id: "check",
          kind: "if",
          cases: [
            {
              when: "input.deep",
              steps: [
                { id: "review", kind: "action", action: "agent:review" },
                { id: "inner", kind: "ask", question: "Inside?" },
              ],
            },
          ],
        },
        { id: "fix", kind: "action", action: "agent:fix-findings", ifFails: "continue" },
        { id: "last", kind: "ask", question: "Done?" },
      ]),
      "last",
      catalog,
    )
    expect(known(all, "review.findings")?.sure).toBe(false)
    expect(known(all, "review.ok")?.sure).toBe(true)
    expect(known(all, "fix.summary")?.sure).toBe(false)

    const inside = knownAt(
      doc([
        {
          id: "check",
          kind: "if",
          cases: [
            {
              when: "input.deep",
              steps: [
                { id: "review", kind: "action", action: "agent:review" },
                { id: "inner", kind: "ask", question: "Inside?" },
              ],
            },
          ],
        },
      ]),
      "inner",
      catalog,
    )
    expect(known(inside, "review.findings")?.sure).toBe(true)
  })

  it("knows item inside an each, turn inside a repeat, and nothing done after", () => {
    const document = doc([
      { id: "review", kind: "action", action: "agent:review" },
      {
        id: "threads",
        kind: "each",
        of: "{{ review.findings }}",
        steps: [
          {
            id: "green",
            kind: "repeat",
            until: "turn>2",
            upTo: 3,
            steps: [{ id: "fix", kind: "action", action: "agent:fix-findings" }],
          },
        ],
      },
      { id: "post", kind: "function", function: "gitlab.post_review" },
    ])
    const all = knownAt(document, "fix", catalog)
    expect(known(all, "item")?.type).toEqual(FINDING)
    expect(known(all, "item.file")?.type).toBe("path")
    expect(known(all, "turn")?.type).toBe("number")
    expect(known(all, "post.posted")).toBeUndefined()
    expect(known(all, "fix.summary")).toBeUndefined()
    expect(knownAt(document, "nothing", catalog)).toEqual([])
  })

  it("lists every reference a value holds", () => {
    expect(
      refsIn({ a: "{{ review.findings }} and {{input.focus}}", b: [1, "{{ target }}"] }).map(
        (ref) => ref.text,
      ),
    ).toEqual(["review.findings", "input.focus", "target"])
  })
})

describe("the variables of the project", () => {
  const withDevs = {
    ...catalog,
    variables: [
      {
        name: "backendDevs",
        description: "",
        type: { list: "string" } as FieldType,
        value: ["ada"],
        approved: false,
        digest: "d",
      },
    ],
  }
  const names = ["backendDevs"]
  const last = { id: "last", kind: "action", action: "agent:review" } as const

  it("are known everywhere, in the hands of who wrote them", () => {
    const all = knownAt(doc([last]), "last", withDevs)
    expect(known(all, "vars.backendDevs")).toMatchObject({ sure: true, trust: "team" })
    expect(grammarOf(all).fields).toContainEqual({ name: "vars.backenddevs.count", type: "number" })
  })

  it("leave their head to a step that already has it", () => {
    const document = doc([
      { id: "vars", kind: "ask", question: "Who?" },
      { ...last, inputs: { focus: "{{ vars.choice }}" } },
    ])
    const all = knownAt(document, "last", withDevs)
    expect(known(all, "vars.backendDevs")).toBeUndefined()
    expect(known(all, "vars.choice")).toBeDefined()
    expect(variablesUsed(document, names)).toEqual([])
  })

  it("are found in the values, the conditions and the code that use them", () => {
    expect(variablesUsed(doc([last]), names)).toEqual([])
    expect(
      variablesUsed(doc([{ ...last, inputs: { who: ["{{ vars.gone.login }}"] } }]), names),
    ).toEqual(["gone"])
    expect(
      variablesUsed(
        doc([
          { id: "if", kind: "if", cases: [{ when: "vars.backenddevs.count>1", steps: [last] }] },
        ]),
        names,
      ),
    ).toEqual(names)
    expect(
      variablesUsed(
        doc([{ id: "code", kind: "code", code: ['import { a } from "daive:variables"'] }]),
        names,
      ),
    ).toEqual(["a"])
  })
})

describe("conditions", () => {
  const all = knownAt(
    doc([
      { id: "fix-ci", kind: "action", action: "agent:review" },
      { id: "last", kind: "ask", question: "Done?" },
    ]),
    "last",
    catalog,
  )

  it("are written in the grammar of what is known", () => {
    const grammar = grammarOf(all)
    const field = (name: string) => grammar.fields.find((one) => one.name === name)
    expect(field("fix_ci.findings.count")?.type).toBe("number")
    expect(field("fix_ci.ok")?.type).toBe("flag")
    expect(field("fix_ci.report")?.type).toBe("contains")
    expect(field("target.pipeline")).toEqual({
      name: "target.pipeline",
      type: "choice",
      choices: ["running", "success", "failed"],
    })
    expect(parseFilter(grammar, "fix_ci.findings.count>0 AND fix_ci.ok")._tag).toBe("Ok")
    expect(parseFilter(grammar, "nothing.here:1")._tag).toBe("Error")
  })

  it("of a wait read only the target", () => {
    const grammar = waitGrammarOf(all)
    expect(parseFilter(grammar, "target.pipeline:success")._tag).toBe("Ok")
    expect(parseFilter(grammar, "fix_ci.ok")._tag).toBe("Error")
  })
})

describe("renameStep", () => {
  it("renames the step and every thread to it, nothing else", () => {
    const document = doc(
      [
        { id: "review", kind: "action", action: "agent:review" },
        {
          id: "green",
          kind: "repeat",
          until: "review.findings.count<1 AND reviewer.ok",
          upTo: 2,
          steps: [
            {
              id: "fix",
              kind: "action",
              action: "agent:fix-findings",
              inputs: {
                findings: "{{ review.findings }}",
                focus: "Fix {{ review.findings.title }} after {{ reviewer.ok }}",
              },
            },
            {
              id: "ci",
              kind: "wait",
              until: "target.pipeline:success",
              fresh: { field: "pipeline_sha", since: "review" },
              upTo: "2 hours",
            },
          ],
        },
        {
          id: "check",
          kind: "if",
          cases: [
            {
              when: "review.ok",
              steps: [{ id: "ask", kind: "ask", question: "{{ review.report }}?" }],
            },
          ],
        },
        {
          id: "each",
          kind: "each",
          of: "{{ review.findings }}",
          steps: [{ id: "x", kind: "ask", question: "Q" }],
        },
      ],
      { outputs: { report: "{{ review.report }}" } },
    )
    const renamed = renameStep(document, "review", "first-look")
    const text = JSON.stringify(renamed)
    expect(text).not.toMatch(/\breview\./)
    expect(text).not.toContain('"id":"review"')
    expect(text).toContain("reviewer.ok")
    expect(renamed.steps[0]?.id).toBe("first-look")
    expect(renamed.outputs).toEqual({ report: "{{ first-look.report }}" })
    const green = renamed.steps[1]
    expect(green?.kind === "repeat" && green.until).toBe(
      "first_look.findings.count<1 AND reviewer.ok",
    )
    expect(green?.kind === "repeat" && green.steps[0]).toMatchObject({
      inputs: {
        findings: "{{ first-look.findings }}",
        focus: "Fix {{ first-look.findings.title }} after {{ reviewer.ok }}",
      },
    })
    expect(green?.kind === "repeat" && green.steps[1]).toMatchObject({
      fresh: { field: "pipeline_sha", since: "first-look" },
    })
    expect(renameStep(document, "nothing", "else")).toEqual(document)
  })
})

describe("a step that goes on in a session", () => {
  const document = doc([
    { id: "grill", kind: "action", action: "agent:review" },
    {
      id: "each",
      kind: "each",
      of: "{{ grill.findings }}",
      steps: [{ id: "inner", kind: "action", action: "agent:review" }],
    },
    {
      id: "revise",
      kind: "action",
      action: "agent:review",
      session: "grill",
      message: "Again: {{ grill.report }}, {{ vars.tone }}",
    },
    { id: "last", kind: "ask", question: "?" },
  ])

  it("follows its step and what its message reads when they are renamed", () => {
    expect(renameStep(document, "grill", "first").steps[2]).toMatchObject({
      session: "first",
      message: "Again: {{ first.report }}, {{ vars.tone }}",
    })
    expect(variablesUsed(document, ["tone"])).toEqual(["tone"])
    expect(readersOf(document, "grill").steps.map((one) => one.id)).toEqual(["each", "revise"])
  })

  it("may take the sessions opened before, not those of an each that is over", () => {
    expect(sessionsBefore(document, "last", catalog).map((one) => one.id)).toEqual(["grill"])
    expect(sessionsBefore(document, "grill", catalog)).toEqual([])
  })
})
