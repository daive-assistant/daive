import { literal, type TargetKindInfo, type Text } from "@daive/sdk/contracts"
import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { AgentMessages } from "../src/messages.ts"
import {
  AgentDocument,
  type AgentTemplate,
  agentIssues,
  availableTemplates,
  DOCUMENT_VERSION,
  decodeDocumentJson,
  documentOfTemplate,
  emptyDocument,
  environmentIssues,
  isEnvironmentIssue,
  MERGE_REQUEST,
  modeOf,
  NO_CATALOG,
  nameOf,
  outputsOf,
  placeholdersOf,
  TEMPLATES,
  templateOf,
  textOf,
} from "../src/shared/index.ts"

const fixCi: AgentDocument = {
  version: 1,
  name: "fix-ci",
  label: "Fix the CI",
  description: "Reads the failed jobs of a merge request and fixes them on its branch.",
  instructions:
    "The pipeline of {{ mr }} failed on branch {{ branch }}.\nFailed jobs:\n{{ failed_jobs }}\nFind the cause, fix it, run the tests, commit and push.",
  model: "sonnet",
  effort: "medium",
  autonomy: "ask",
  limits: { turns: 60 },
  inputs: [
    { name: "mr", type: { target: "gitlab.merge_request" }, label: literal("Merge request") },
    { name: "branch", type: "branch", label: literal("Branch") },
    { name: "failed_jobs", type: "markdown", label: literal("Failed jobs") },
  ],
  bindings: [
    {
      kind: "gitlab.merge_request",
      role: "mr",
      inputs: {
        mr: { from: "target" },
        branch: { from: "target", field: "source_branch" },
        failed_jobs: { from: "target", field: "failed_jobs" },
      },
      recommendAt: ["pipelineFailed"],
    },
  ],
  placement: { _tag: "TargetBranch" },
  outputs: [],
  effects: "external",
}

const PREFIX = `${AgentMessages.namespace}.issue.`

const codes = (document: AgentDocument) =>
  agentIssues(document).map((issue) => `${issue.at}:${issue.code.replace(PREFIX, "")}`)

const located = (issues: ReadonlyArray<{ readonly at?: string; readonly code: string }>) =>
  issues.map((issue) => [issue.at, issue.code.replace(PREFIX, "")])

const decoded = (json: unknown): AgentDocument | null => {
  const result = decodeDocumentJson(json)
  return Result.isSuccess(result) ? result.success : null
}

const mergeRequestKind: TargetKindInfo = {
  kind: "gitlab.merge_request",
  plugin: "gitlab",
  label: literal("Merge request"),
  plural: literal("Merge requests"),
  fields: [
    {
      name: "source_branch",
      type: "branch",
      label: literal("Branch"),
      description: "Its source branch.",
      trust: "own",
      lazy: false,
      builtin: false,
    },
  ],
  stages: [
    {
      id: "pipelineFailed",
      label: literal("Pipeline failed"),
      rule: literal("Its latest pipeline failed."),
      tone: "danger",
    },
  ],
  hasBranch: true,
  parses: true,
  events: [],
  views: [],
}

describe("the agent file", () => {
  it("decodes as it is written, and has no problem", () => {
    assert.deepStrictEqual(decoded(JSON.parse(JSON.stringify(fixCi))), fixCi)
    assert.deepStrictEqual(agentIssues(fixCi), [])
  })

  it("is written back as it was read, two spaces and a final new line", () => {
    const text = textOf(fixCi)
    assert.isTrue(text.endsWith("}\n"))
    assert.isTrue(text.includes('\n  "name": "fix-ci",'))
    assert.deepStrictEqual(decoded(JSON.parse(text)), fixCi)
  })

  it("is always written in the version this plugin reads", () => {
    const stale = { ...fixCi, version: 7 } as unknown as AgentDocument
    assert.strictEqual(JSON.parse(textOf(stale)).version, DOCUMENT_VERSION)
  })

  it("starts at version 1, and a file of another version does not decode", () => {
    assert.strictEqual(DOCUMENT_VERSION, 1)
    assert.isNull(decoded({ ...fixCi, version: 2 }))
    assert.isNull(decoded({ version: 1 }))
    assert.isNull(decoded("not an agent"))
  })

  it("shows its output as fields or a text, never through a presenter", () => {
    assert.isNotNull(decoded({ ...fixCi, output: { form: "fields" } }))
    assert.isNotNull(decoded({ ...fixCi, output: { form: "text" } }))
    assert.isNull(decoded({ ...fixCi, output: { form: "view", presenter: "x", ref: "report" } }))
  })

  it("keeps nothing it does not know when written again", () => {
    const read = decoded({ ...fixCi, reactions: [], prepare: { script: "check" }, extensions: {} })
    assert.isNotNull(read)
    const written = JSON.parse(textOf(read ?? fixCi)) as Record<string, unknown>
    for (const key of ["reactions", "prepare", "extensions", "steps"]) {
      assert.isUndefined(written[key], key)
    }
  })

  it("starts empty, asking me, with only what a person must write missing", () => {
    const empty = emptyDocument()
    assert.isTrue(Schema.is(AgentDocument)(empty))
    assert.strictEqual(empty.autonomy, "ask")
    assert.deepStrictEqual(codes(empty), [
      "name:nameEmpty",
      "label:labelEmpty",
      "instructions:instructionsEmpty",
    ])
  })
})

describe("the problems of an agent", () => {
  it("maps each problem to its field", () => {
    assert.deepStrictEqual(
      codes({
        ...fixCi,
        name: "Fix CI",
        label: " ",
        instructions: "Fix {{ mr }} and {{ pipeline }}",
        limits: { turns: 0 },
        inputs: [
          fixCi.inputs[0] as AgentDocument["inputs"][number],
          { name: "mr", type: "string", label: literal("Again") },
          { name: "Bad", type: "string", label: literal("") },
          { name: "daive_run", type: "string", label: literal("Reserved") },
        ],
      }),
      [
        "name:nameInvalid",
        "label:labelEmpty",
        "inputs.1.name:inputDuplicate",
        "inputs.2.name:inputNameInvalid",
        "inputs.2.label:inputLabelEmpty",
        "inputs.3.name:inputNameInvalid",
        "bindings.0.inputs.branch:bindingStray",
        "bindings.0.inputs.failed_jobs:bindingStray",
        "instructions:unknownInput",
        "limits.turns:turnsInvalid",
      ],
    )
    assert.deepStrictEqual(
      codes({ ...fixCi, bindings: [], placement: { _tag: "Isolated", name: "ticket" } }),
      ["placement:placementInput"],
    )
    assert.deepStrictEqual(codes({ ...fixCi, name: "", instructions: "  " }), [
      "name:nameEmpty",
      "instructions:instructionsEmpty",
    ])
  })

  it("takes turns as a whole number within bounds, and a model id that is not blank", () => {
    assert.deepStrictEqual(codes({ ...fixCi, limits: { turns: 1.5 } }), [
      "limits.turns:turnsInvalid",
    ])
    assert.deepStrictEqual(codes({ ...fixCi, limits: { turns: 501 } }), [
      "limits.turns:turnsInvalid",
    ])
    assert.deepStrictEqual(codes({ ...fixCi, limits: { turns: 500 } }), [])
    assert.deepStrictEqual(codes({ ...fixCi, model: " " }), ["model:modelEmpty"])
  })

  it("checks the fields of its output", () => {
    const field = {
      name: "summary",
      type: "markdown" as const,
      label: literal("Summary"),
      description: "What was done.",
    }
    assert.deepStrictEqual(
      codes({
        ...fixCi,
        output: { form: "fields" },
        outputs: [
          field,
          { ...field, label: literal("") },
          { ...field, name: "Bad", description: " " },
          { ...field, name: "attachment", type: "file" },
        ],
      }),
      [
        "outputs.1.name:outputDuplicate",
        "outputs.1.label:outputLabelEmpty",
        "outputs.2.name:outputNameInvalid",
        "outputs.2.description:outputDescriptionEmpty",
        "outputs.3.type:outputFile",
      ],
    )
    assert.deepStrictEqual(codes({ ...fixCi, output: { form: "fields" }, outputs: [field] }), [])
  })

  it("gives a text form its one text field when the file does not hold it", () => {
    const outputs = outputsOf({ ...fixCi, output: { form: "text" }, outputs: [] })
    assert.deepStrictEqual(
      outputs.map((one) => [one.name, one.type]),
      [["text", "markdown"]],
    )
    assert.deepStrictEqual(outputsOf(fixCi), [])
  })
})

describe("the problems of my setup", () => {
  it("names the kinds and operations no plugin of the project brings", () => {
    const issues = environmentIssues(
      { ...fixCi, tools: ["gitlab.read_merge_request"] },
      { targetKinds: [], operations: [] },
    )
    assert.deepStrictEqual(located(issues), [
      ["bindings.0.kind", "kindMissing"],
      ["tools.0", "operationMissing"],
    ])
    assert.isTrue(issues.every(isEnvironmentIssue))
    assert.isFalse(agentIssues({ ...fixCi, name: "" }).some(isEnvironmentIssue))
  })

  it("takes any kind for a binding on every kind", () => {
    assert.deepStrictEqual(
      environmentIssues({ ...fixCi, bindings: [{ kind: "*" }] }, NO_CATALOG),
      [],
    )
  })

  it("takes a tool a plugin offers to actions, and only one it offers", () => {
    const tool = (id: string, offered: boolean) => ({
      id,
      name: id.replace(".", "_"),
      plugin: "notes",
      label: literal("Note"),
      description: "Writes a note.",
      writes: false,
      offered,
      everywhere: false,
    })
    const issues = environmentIssues(
      { ...fixCi, bindings: [], tools: ["notes.write_note", "notes.hidden"] },
      {
        targetKinds: [],
        operations: [],
        tools: [tool("notes.write_note", true), tool("notes.hidden", false)],
      },
    )
    assert.deepStrictEqual(located(issues), [["tools.1", "operationMissing"]])
  })

  it("names a field or a stage the kind does not have", () => {
    const issues = environmentIssues(
      {
        ...fixCi,
        bindings: [
          {
            kind: "gitlab.merge_request",
            inputs: {
              branch: { from: "target", field: "nope" },
              failed_jobs: { from: "target", field: "source_branch" },
            },
            recommendAt: ["pipelineFailed", "gone"],
          },
        ],
      },
      { targetKinds: [mergeRequestKind], operations: [] },
    )
    assert.deepStrictEqual(located(issues), [
      ["bindings.0.inputs.branch", "fieldUnknown"],
      ["bindings.0.recommendAt", "stageUnknown"],
    ])
  })
})

describe("words and names", () => {
  it("reads its placeholders, each once", () => {
    assert.deepStrictEqual(placeholdersOf("{{mr}} {{ branch }} {{ mr }}"), ["mr", "branch"])
  })

  it("gives a key from a label", () => {
    assert.strictEqual(nameOf("Fix the CI"), "fix-the-ci")
    assert.strictEqual(nameOf("  Café · review of an MR  "), "cafe-review-of-an-mr")
    assert.strictEqual(nameOf("x".repeat(80)).length, 64)
  })

  it("asks by default, and maps each autonomy to Claude Code's mode", () => {
    assert.deepStrictEqual(
      [modeOf("ask"), modeOf("auto"), modeOf("plan")],
      ["default", "auto", "plan"],
    )
  })
})

describe("the templates", () => {
  const render = (text: Text) => ("literal" in text ? text.literal : text.key)

  it("are five, each a valid agent with no problem", () => {
    assert.deepStrictEqual(
      TEMPLATES.map((one) => one.id),
      ["review", "fix-ci", "address-threads", "implement", "rebase"],
    )
    for (const template of TEMPLATES) {
      const document = documentOfTemplate(template, render)
      assert.strictEqual(document.version, DOCUMENT_VERSION)
      assert.strictEqual(document.name, template.id)
      assert.strictEqual(document.template, template.id)
      assert.isTrue(Schema.is(AgentDocument)(document), template.id)
      assert.deepStrictEqual(agentIssues(document), [], template.id)
      assert.deepStrictEqual(decoded(JSON.parse(textOf(document))), document, template.id)
    }
  })

  it("ask before acting, and reach GitLab only through its operations", () => {
    for (const template of TEMPLATES) {
      assert.strictEqual(template.document.autonomy, "ask", template.id)
      for (const tool of template.document.tools ?? []) {
        assert.isTrue(tool.startsWith("gitlab."), tool)
      }
    }
  })

  it("say they write outside when one of their tools posts", () => {
    const review = templateOf("review")
    assert.include(review?.document.tools ?? [], "gitlab.post_review")
    assert.strictEqual(review?.document.effects, "external")
  })

  it("name the kinds they plug onto", () => {
    for (const template of TEMPLATES) {
      assert.deepStrictEqual(
        template.document.bindings.map((binding) => binding.kind),
        template.kinds,
        template.id,
      )
    }
  })

  it("are offered only when the project has every kind they plug onto", () => {
    const ids = (templates: ReadonlyArray<AgentTemplate>) => templates.map((one) => one.id)
    assert.deepStrictEqual(ids(availableTemplates(["workspace", "worktree"])), ["implement"])
    assert.deepStrictEqual(ids(availableTemplates(["workspace", "worktree", MERGE_REQUEST])), [
      "review",
      "fix-ci",
      "address-threads",
      "implement",
      "rebase",
    ])
    assert.deepStrictEqual(ids(availableTemplates([])), [])
  })

  it("give an input its words as the person read them", () => {
    const implement = templateOf("implement")
    assert.isDefined(implement)
    const document = documentOfTemplate(implement as AgentTemplate, () => "rendered")
    assert.deepStrictEqual(document.inputs[0]?.label, literal("rendered"))
    assert.deepStrictEqual(document.inputs[0]?.help, literal("rendered"))
    assert.isUndefined(templateOf("nope"))
  })

  it("have every word in the catalog", () => {
    const keys = new Set(
      Object.keys(AgentMessages.messages.en).map((key) => `${AgentMessages.namespace}.${key}`),
    )
    for (const template of TEMPLATES) {
      for (const text of [
        template.label,
        template.description,
        ...template.document.inputs.flatMap((one) =>
          one.help === undefined ? [one.label] : [one.label, one.help],
        ),
      ]) {
        assert.isTrue("key" in text && keys.has(text.key), JSON.stringify(text))
      }
    }
  })
})

describe("the catalog of the plugin", () => {
  it("is the plugin's own namespace", () => {
    assert.strictEqual(AgentMessages.namespace, "agents")
  })

  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(AgentMessages), [])
  })

  it("has a sentence for every problem an agent can have", () => {
    const keys = new Set(Object.keys(AgentMessages.messages.en))
    const document: AgentDocument = {
      ...fixCi,
      name: "Bad Name",
      label: "",
      model: "",
      limits: { turns: 0 },
      tools: ["gone.op"],
      outputs: [{ name: "Bad", type: "file", label: literal(""), description: "" }],
    }
    for (const issue of [
      ...agentIssues(document),
      ...environmentIssues(document, NO_CATALOG),
      ...agentIssues({ ...document, name: "" }),
    ]) {
      assert.isTrue(keys.has(issue.code.slice(`${AgentMessages.namespace}.`.length)), issue.code)
    }
  })
})
