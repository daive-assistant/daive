import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import {
  ActionStep,
  AskStep,
  CodeStep,
  EachStep,
  FunctionStep,
  IfStep,
  LIMITS,
  ParallelStep,
  parseDocument,
  printDocument,
  RESERVED_IDS,
  RepeatStep,
  Span,
  type Step,
  StepId,
  spanMs,
  unknownKeysOf,
  WaitStep,
  type WorkflowDocument,
} from "./document.ts"

/** `workflows/fix-until-green.json`, as the spec writes it. */
const FIX_UNTIL_GREEN = `{
  "version": 1,
  "label": "Review, then fix until green",
  "description": "A review, fixes until the pipeline passes, then the comments after my yes.",
  "inputs": [{ "name": "focus", "type": "string", "label": { "literal": "What to look at" } }],
  "bindings": [{ "kind": "gitlab.merge_request" }],
  "budget": 10,
  "steps": [
    { "id": "review", "kind": "action", "action": "agent:review" },
    {
      "id": "green",
      "kind": "repeat",
      "until": "ci.pipeline:success",
      "upTo": 3,
      "steps": [
        {
          "id": "fix",
          "kind": "action",
          "action": "agent:fix-findings",
          "inputs": { "findings": "{{ review.findings }}", "focus": "{{ input.focus }}" }
        },
        {
          "id": "ci",
          "kind": "wait",
          "until": "target.pipeline:success,failed",
          "fresh": { "field": "pipeline_sha", "since": "fix" },
          "upTo": "2 hours"
        }
      ]
    },
    {
      "id": "post",
      "kind": "function",
      "function": "gitlab.post_review",
      "inputs": { "comments": "{{ review.findings }}" }
    }
  ],
  "outputs": { "posted": "{{ post.posted }}" }
}
`

/** A draw from `seed`: the same seed, the same numbers. */
const drawer = (seed: number) => {
  let state = (Math.abs(seed) % 2_147_483_647) + 1
  return (n: number): number => {
    state = (state * 48_271) % 2_147_483_647
    return state % n
  }
}

/** A random document from `seed`: every kind of step, blocks inside blocks, values of every shape. */
const drawn = (seed: number): WorkflowDocument => {
  const draw = drawer(seed)
  let next = 0
  const id = () => `s${next++}`
  const value = (depth: number): WorkflowDocument["outputs"] extends unknown ? unknown : never => {
    switch (draw(depth > 1 ? 4 : 6)) {
      case 0:
        return "{{ input.focus }}"
      case 1:
        return draw(1000)
      case 2:
        return draw(2) === 0
      case 3:
        return `text ${"x".repeat(draw(60))} {{ s0.ok }}`
      case 4:
        return [value(depth + 1), value(depth + 1)]
      default:
        return { b: value(depth + 1), a: value(depth + 1) }
    }
  }
  const steps = (depth: number): ReadonlyArray<Step> =>
    Array.from({ length: 1 + draw(3) }, () => step(depth))
  const step = (depth: number): Step => {
    const kind = draw(depth >= 3 ? 4 : 8)
    const common = {
      id: id(),
      ...(draw(3) === 0 ? { label: `Step ${"y".repeat(draw(30))}` } : {}),
      ...(draw(4) === 0 ? { ifFails: "continue" as const } : {}),
    }
    switch (kind) {
      case 0:
        return {
          ...common,
          kind: "action",
          action: "agent:review",
          ...(draw(2) === 0
            ? { inputs: { focus: value(0) as never, more: value(0) as never } }
            : {}),
        }
      case 1:
        return { ...common, kind: "function", function: "gitlab.get_pipeline", retries: 2 }
      case 2:
        return {
          ...common,
          kind: "ask",
          question: "Go on?",
          ...(draw(2) === 0 ? { choices: [{ name: "yes", label: "Yes" }] } : {}),
        }
      case 3:
        return draw(2) === 0
          ? { ...common, kind: "wait", for: "10 minutes" }
          : {
              ...common,
              kind: "wait",
              until: "target.pipeline:success",
              fresh: { field: "pipeline_sha", since: "s0" },
              upTo: "2 hours",
            }
      case 4:
        return {
          ...common,
          kind: "if",
          cases: [{ when: "s0.ok", steps: steps(depth + 1) }],
          ...(draw(2) === 0 ? { otherwise: steps(depth + 1) } : {}),
        }
      case 5:
        return {
          ...common,
          kind: "parallel",
          branches: [
            { label: "One", steps: steps(depth + 1) },
            { label: "Two", steps: steps(depth + 1) },
          ],
        }
      case 6:
        return {
          ...common,
          kind: "each",
          of: "{{ s0.findings }}",
          atOnce: 4,
          steps: steps(depth + 1),
        }
      default:
        return { ...common, kind: "repeat", until: "s0.ok", upTo: 3, steps: steps(depth + 1) }
    }
  }
  return {
    version: 1,
    label: "Drawn",
    ...(draw(2) === 0 ? { description: "A drawn workflow." } : {}),
    bindings: [{ kind: "gitlab.merge_request" }],
    ...(draw(2) === 0 ? { budget: 1 + draw(99) } : {}),
    steps: steps(0),
    outputs: { done: "{{ s0.ok }}" },
  }
}

/**
 * The same document, the keys of the document and of its steps in another order, at every depth.
 * The keys of a record of values (a step's `inputs`) are data: their order is kept.
 */
const reversed = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(reversed)
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).map(([k, v]) => [k, k === "inputs" ? v : reversed(v)])
    const schemaKeyed = "kind" in value || "version" in value
    return Object.fromEntries(schemaKeyed ? entries.reverse() : entries)
  }
  return value
}

describe("printDocument", () => {
  it.prop("prints the same bytes twice, whatever the order of the keys", [Schema.Int], ([seed]) => {
    const document = drawn(seed)
    const printed = printDocument(document)
    expect(printDocument(reversed(document) as WorkflowDocument)).toBe(printed)
    const read = parseDocument(printed)
    expect(read).not.toBeNull()
    expect(printDocument(read as WorkflowDocument)).toBe(printed)
    for (const line of printed.split("\n")) {
      const opens = /[[{]$/.test(line.trimEnd())
      if (!opens && /[[{]/.test(line) && !line.trimStart().startsWith('"')) {
        expect(line.length).toBeLessThan(100)
      }
    }
  })

  it("prints fix-until-green.json as it is written", () => {
    const document = parseDocument(FIX_UNTIL_GREEN)
    expect(document).not.toBeNull()
    expect(printDocument(document as WorkflowDocument)).toBe(FIX_UNTIL_GREEN)
    expect(printDocument(reversed(document) as WorkflowDocument)).toBe(FIX_UNTIL_GREEN)
  })

  it("leaves out what is absent, and what the schema does not know but in a step", () => {
    const printed = printDocument({
      version: 1,
      label: "Short",
      extra: 1,
      steps: [{ id: "only", kind: "ask", question: "Go?" }],
    } as WorkflowDocument)
    expect(printed).toBe(
      '{\n  "version": 1,\n  "label": "Short",\n  "steps": [\n    { "id": "only", "kind": "ask", "question": "Go?" }\n  ]\n}\n',
    )
  })

  it("reads no text that is not a workflow", () => {
    expect(parseDocument("{")).toBeNull()
    expect(parseDocument('{"version":2,"label":"x","steps":[]}')).toBeNull()
    expect(
      parseDocument('{"version":1,"label":"x","steps":[{"id":"Bad","kind":"ask","question":"?"}]}'),
    ).toBeNull()
  })
})

describe("the document", () => {
  it("bounds ids, spans and the tree", () => {
    const isId = Schema.is(StepId)
    expect(isId("fix-ci")).toBe(true)
    expect(isId("Fix")).toBe(false)
    expect(isId(`a${"b".repeat(40)}`)).toBe(false)
    expect(RESERVED_IDS).toEqual(["input", "target", "item", "turn"])
    const isSpan = Schema.is(Span)
    expect(isSpan("2 hours")).toBe(true)
    expect(isSpan("1 day")).toBe(true)
    expect(isSpan("0 minutes")).toBe(false)
    expect(isSpan("2 weeks")).toBe(false)
    expect(spanMs("2 hours")).toBe(7_200_000)
    expect(spanMs("soon")).toBeNull()
    expect(LIMITS).toEqual({ steps: 100, nesting: 4, items: 200, turns: 5 })
  })
})

describe("the keys of a step", () => {
  it("are the ones its schema has", () => {
    for (const [kind, schema] of Object.entries({
      action: ActionStep,
      function: FunctionStep,
      code: CodeStep,
      ask: AskStep,
      wait: WaitStep,
      if: IfStep,
      parallel: ParallelStep,
      each: EachStep,
      repeat: RepeatStep,
    })) {
      const { fields } = (schema as unknown as { schema: { fields: Record<string, unknown> } })
        .schema
      const step = { ...fields, kind, more: 1 } as unknown as Step
      expect(unknownKeysOf(step)).toEqual(["more"])
      expect(Object.keys(fields).length).toBeGreaterThan(3)
    }
  })

  it("keep the ones no step has, read and printed after the others", () => {
    const text = `{"version":1,"label":"L","steps":[{"zz":1,"id":"a","kind":"ask","question":"?"}]}`
    const document = parseDocument(text) as WorkflowDocument
    expect(unknownKeysOf(document.steps[0] as Step)).toEqual(["zz"])
    expect(printDocument(document)).toContain(
      '{ "id": "a", "kind": "ask", "question": "?", "zz": 1 }',
    )
  })
})
