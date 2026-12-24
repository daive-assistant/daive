import {
  ActionDef,
  launchableIssues,
  launchableOfAction,
  literal,
  type TargetKindInfo,
  type Text,
} from "@daive/sdk/contracts"
import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { Result, Schema } from "effect"
import { AgentMessages } from "../src/messages.ts"
import { entryOf } from "../src/server/application/AgentStore.ts"
import {
  actionDefOf,
  outputProblemsOf,
  sessionSpecOf,
  titleOf,
} from "../src/server/domain/agent.ts"
import {
  AgentDocument,
  type AgentTemplate,
  agentIssues,
  availableTemplates,
  CHANNEL,
  DOCUMENT_VERSION,
  decodeDocumentJson,
  documentOfTemplate,
  emptyDocument,
  environmentIssues,
  FILL_TOOLS,
  GITLAB,
  ISSUE,
  READ_ISSUE as ISSUE_READ,
  isEnvironmentIssue,
  KEEP_TOOLS,
  modeOf,
  NO_CATALOG,
  nameOf,
  outputsOf,
  placeholdersOf,
  READ_CHANNEL,
  READ_THREAD,
  TEMPLATES,
  templateOf,
  textOf,
} from "../src/shared/index.ts"
import { MR_42, runOf } from "./fixtures.ts"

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

  it("names a variable the project lacks, which is no input to declare", () => {
    const document = { ...fixCi, bindings: [], instructions: "{{ vars.team }} {{ vars.gone }}" }
    assert.isFalse(agentIssues(document).some((one) => one.at === "instructions"))
    const issues = environmentIssues(document, {
      targetKinds: [],
      operations: [],
      variables: [{ name: "team" }],
    })
    assert.deepStrictEqual(
      issues.map((one) => [one.code, one.params?.name]),
      [["core.variables.issue.unknown", "gone"]],
    )
    assert.isTrue(issues.every(isEnvironmentIssue))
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

  it("are fourteen, each a valid agent with no problem", () => {
    assert.deepStrictEqual(
      TEMPLATES.map((one) => one.id),
      [
        "review",
        "fix-ci",
        "address-threads",
        "review-pull-request",
        "fix-ci-pull-request",
        "address-threads-pull-request",
        "implement",
        "rebase",
        "rebase-pull-request",
        "work-on-issue",
        "refine-issue",
        "follow-channel",
        "keep-my-knowledge",
        "fill-my-knowledge",
      ],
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

  it("ask before acting, and reach another service only through its operations", () => {
    for (const template of TEMPLATES) {
      assert.strictEqual(template.document.autonomy, "ask", template.id)
      for (const tool of template.document.tools ?? []) {
        assert.isTrue(
          tool === "linear.read_issue" || /^(gitlab|github|slack|knowledge)\./.test(tool),
          tool,
        )
      }
    }
  })

  it("read an issue and write nothing on it", () => {
    for (const id of ["work-on-issue", "refine-issue"]) {
      const template = templateOf(id)
      assert.deepStrictEqual(template?.document.tools, [ISSUE_READ])
      assert.strictEqual(template?.document.effects, "local", id)
      assert.deepStrictEqual(template?.kinds, [ISSUE], id)
    }
  })

  it("bind an issue's fields, and recommend refining at the stage refine", () => {
    const work = templateOf("work-on-issue")
    assert.deepStrictEqual(work?.document.bindings[0]?.inputs, {
      issue: { from: "target" },
      name: { from: "target", field: "name" },
      base: { from: "target", field: "base_branch" },
      description: { from: "target", field: "description" },
    })
    assert.deepStrictEqual(work?.document.placement, {
      _tag: "Isolated",
      name: "name",
      base: "base",
      branch: "target",
    })
    const refine = templateOf("refine-issue")
    assert.deepStrictEqual(refine?.document.bindings[0]?.recommendAt, ["refine"])
    assert.deepStrictEqual(refine?.document.bindings[0]?.inputs?.description, {
      from: "target",
      field: "description",
    })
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
    assert.deepStrictEqual(ids(availableTemplates(["workspace", "worktree"], [])), ["implement"])
    assert.deepStrictEqual(ids(availableTemplates(["workspace", "worktree", GITLAB.kind], [])), [
      "review",
      "fix-ci",
      "address-threads",
      "implement",
      "rebase",
    ])
    assert.deepStrictEqual(ids(availableTemplates([], [])), [])
  })

  it("show the two issue ones only when the project has the issue kind", () => {
    const ids = (templates: ReadonlyArray<AgentTemplate>) => templates.map((one) => one.id)
    assert.deepStrictEqual(ids(availableTemplates(["workspace", "worktree", ISSUE], [])), [
      "implement",
      "work-on-issue",
      "refine-issue",
    ])
    assert.notInclude(
      ids(availableTemplates(["workspace", "worktree", GITLAB.kind], [])),
      "refine-issue",
    )
  })

  it("offer following a channel only when the project has the channel kind", () => {
    const ids = (kinds: ReadonlyArray<string>) => availableTemplates(kinds, []).map((one) => one.id)
    assert.notInclude(ids(["workspace", "worktree", GITLAB.kind, ISSUE]), "follow-channel")
    assert.deepStrictEqual(ids(["workspace", "worktree", CHANNEL]), ["implement", "follow-channel"])
  })

  it("offer the ones that write my knowledge only when the project has every tool they need", () => {
    const ids = (tools: ReadonlyArray<string>) =>
      availableTemplates(["workspace"], tools).map((one) => one.id)
    assert.deepStrictEqual(ids(KEEP_TOOLS), ["implement", "keep-my-knowledge"])
    assert.deepStrictEqual(ids(FILL_TOOLS), ["implement", "fill-my-knowledge"])
    assert.deepStrictEqual(ids(KEEP_TOOLS.slice(1)), ["implement"])
    assert.deepStrictEqual(availableTemplates([], [...KEEP_TOOLS, ...FILL_TOOLS]), [])
  })

  it("name every tool they need, and need nothing I would have to type", () => {
    for (const id of ["keep-my-knowledge", "fill-my-knowledge"]) {
      const template = templateOf(id)
      assert.deepStrictEqual(template?.document.tools, template?.needs, id)
      assert.strictEqual(template?.document.effects, "external", id)
      assert.strictEqual(template?.document.effort, "medium", id)
      assert.isDefined(template?.document.limits?.turns, id)
      // What feeds the base launches it with no input.
      assert.isTrue(
        template?.document.inputs.every((one) => one.default !== undefined),
        id,
      )
    }
    assert.strictEqual(templateOf("fill-my-knowledge")?.document.inputs[0]?.default, 40)
  })

  it("follow a channel by reading it, never by writing", () => {
    const template = templateOf("follow-channel")
    assert.deepStrictEqual(template?.document.tools, [READ_CHANNEL, READ_THREAD])
    assert.strictEqual(template?.document.effects, "read")
    assert.strictEqual(template?.document.model, "sonnet")
    // Never "plan": a proposed plan would hold the run for me.
    assert.strictEqual(template?.document.autonomy, "ask")
    const document = documentOfTemplate(template as AgentTemplate, render)
    const spec = sessionSpecOf(document, runOf("follow-channel"))
    assert.strictEqual(spec.permissionMode, "default")
    assert.strictEqual(spec.tools?.length, 2)
  })

  it("take a channel's summary and how far it read, neither needed the first time", () => {
    const document = documentOfTemplate(templateOf("follow-channel") as AgentTemplate, render)
    assert.deepStrictEqual(
      document.inputs.map((one) => [one.name, one.required !== false]),
      [
        ["channel", true],
        ["brief", false],
        ["read_to", false],
      ],
    )
    const channelKind: TargetKindInfo = {
      ...mergeRequestKind,
      kind: CHANNEL,
      plugin: "slack",
      fields: ["brief", "read_to"].map((name) => ({
        name,
        type: name === "brief" ? "markdown" : "date",
        label: literal(name),
        description: name,
        trust: "team",
        lazy: false,
        builtin: false,
      })),
      stages: [],
      hasBranch: false,
    }
    const def = actionDefOf(
      entryOf(document.name, textOf(document), "/project/agents/follow-channel.json", 0),
    )
    assert.isNotNull(def)
    assert.deepStrictEqual(
      launchableIssues(launchableOfAction("agent", def as ActionDef), { kinds: [channelKind] }),
      [],
    )
    assert.deepStrictEqual(
      environmentIssues(document, {
        targetKinds: [channelKind],
        operations: [],
        tools: [READ_CHANNEL, READ_THREAD].map((id) => ({
          id,
          name: id.replace(".", "_"),
          plugin: "slack",
          label: literal(id),
          description: id,
          writes: false,
          offered: true,
          everywhere: false,
        })),
      }),
      [],
    )
  })

  it("give back a summary, and proposed replies that may be none", () => {
    const document = documentOfTemplate(templateOf("follow-channel") as AgentTemplate, render)
    const outputs = outputsOf(document)
    assert.deepStrictEqual(document.output, { form: "fields" })
    assert.deepStrictEqual(outputs[0]?.label, literal("agents.template.output.summary"))
    assert.deepStrictEqual(outputProblemsOf(outputs, { summary: "- Quiet." }), [])
    assert.deepStrictEqual(outputProblemsOf(outputs, { summary: "- Quiet.", replies: [] }), [])
    assert.deepStrictEqual(
      outputProblemsOf(outputs, {
        summary: "- Ana asks.",
        replies: [{ thread: "t1", body: "Yes.", why: "She asks." }],
      }),
      [],
    )
    assert.strictEqual(outputProblemsOf(outputs, { replies: [] }).length, 1)
    assert.strictEqual(
      outputProblemsOf(outputs, { summary: "- Ana asks.", replies: [{ thread: "t1" }] }).length > 0,
      true,
    )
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
        ...(template.document.outputs ?? []).map((one) => one.label),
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

describe("an agent file as the server reads it", () => {
  const file = "/project/agents/fix-ci.json"

  it("is its document and its problems, with the digest of its text", () => {
    const entry = entryOf("fix-ci", textOf(fixCi), file, 7)
    assert.deepStrictEqual(entry.document, fixCi)
    assert.deepStrictEqual(entry.issues, [])
    assert.strictEqual(entry.file, file)
    assert.strictEqual(entry.updatedAt, 7)
    assert.notStrictEqual(entry.digest, entryOf("fix-ci", JSON.stringify(fixCi), file, 7).digest)
  })

  it("says why a file is not an agent, rather than failing", () => {
    for (const text of [
      "{ not json",
      JSON.stringify({ version: 1 }),
      JSON.stringify({ ...fixCi, version: 2 }),
    ]) {
      const entry = entryOf("broken", text, file, 0)
      assert.isNull(entry.document)
      assert.deepStrictEqual(
        entry.issues.map((issue) => issue.code),
        [`${AgentMessages.namespace}.issue.unreadable`],
      )
    }
  })

  it("says when the file's name is not the agent's", () => {
    const entry = entryOf("other", JSON.stringify(fixCi), "/project/agents/other.json", 0)
    assert.deepStrictEqual(located(entry.issues), [["name", "fileName"]])
  })
})

describe("the action definition of an agent", () => {
  const defOf = (document: unknown) =>
    actionDefOf(entryOf("fix-ci", JSON.stringify(document), "/project/agents/fix-ci.json", 0))

  it("is a valid definition, its words as written, its problems listed", () => {
    const def = defOf(fixCi)
    assert.isTrue(Schema.is(ActionDef)(def))
    assert.deepStrictEqual(def?.label, literal("Fix the CI"))
    assert.deepStrictEqual(def?.placement, { _tag: "TargetBranch" })
    assert.strictEqual(def?.effects, "external")
    assert.deepStrictEqual(def?.issues, [])
    assert.isUndefined(def?.button)
    assert.isUndefined(def?.output)
  })

  it("is named by its key while its label is blank, and lists the problem", () => {
    const def = defOf({ ...fixCi, label: " " })
    assert.deepStrictEqual(def?.label, literal("fix-ci"))
    assert.deepStrictEqual(located(def?.issues ?? []), [["label", "labelEmpty"]])
  })

  it("gives its next-step button: the label as written, the icon", () => {
    const def = defOf({ ...fixCi, button: { label: " CI ", icon: "wrench" } })
    assert.isTrue(Schema.is(ActionDef)(def))
    assert.deepStrictEqual(def?.button, { label: literal("CI"), icon: "wrench" })
  })

  it("says that its targets do not offer it, as its file does", () => {
    const def = defOf({ ...fixCi, inMenus: false })
    assert.isTrue(Schema.is(ActionDef)(def))
    assert.isFalse(def?.inMenus)
    assert.isFalse("inMenus" in (defOf(fixCi) ?? {}))
  })

  it("names the session tools it gives, and none when it has none", () => {
    const def = defOf({ ...fixCi, tools: ["gitlab.read_merge_request", "gitlab.post_review"] })
    assert.isTrue(Schema.is(ActionDef)(def))
    assert.deepStrictEqual(def?.tools, ["gitlab.read_merge_request", "gitlab.post_review"])
    assert.isFalse("tools" in (defOf({ ...fixCi, tools: [] }) ?? {}))
  })

  it("gives its output form, and the text field a text form needs", () => {
    const def = defOf({ ...fixCi, output: { form: "text" } })
    assert.isTrue(Schema.is(ActionDef)(def))
    assert.deepStrictEqual(def?.output, { form: "text" })
    assert.deepStrictEqual(
      def?.outputs.map((one) => one.name),
      ["text"],
    )
  })

  it("takes the default effects, and nothing of what an agent no longer holds", () => {
    const { effects: _, ...rest } = fixCi
    const def = defOf({ ...rest, reactions: [], prepare: { script: "check" }, extensions: {} })
    assert.strictEqual(def?.effects, "local")
    for (const key of ["reactions", "prepare", "extensions"]) {
      assert.isFalse(def !== null && key in def, key)
    }
  })

  it("lists a file that does not decode, with why, and none whose name cannot be a key", () => {
    const broken = actionDefOf(entryOf("broken", "{", "/project/agents/broken.json", 0))
    assert.isTrue(Schema.is(ActionDef)(broken))
    assert.deepStrictEqual(broken?.label, literal("broken"))
    assert.deepStrictEqual(
      broken?.issues.map((issue) => issue.code),
      [`${AgentMessages.namespace}.issue.unreadable`],
    )
    assert.isNull(actionDefOf(entryOf("Not A Name", "{", "/project/agents/x.json", 0)))
  })
})

describe("the session of a run of an agent", () => {
  it("is named by keys, with the agent's model, autonomy, limit, result and tools, may sleep and has subagents", () => {
    const spec = sessionSpecOf(
      { ...fixCi, tools: ["gitlab.read_merge_request", "gitlab.post_review"] },
      runOf("fix-ci", { mr: [MR_42] }),
    )
    assert.deepStrictEqual(spec, {
      title: "fix-ci · team/api!42",
      permissionMode: "default",
      result: { verdict: true, outputs: [] },
      canSleep: true,
      subagents: true,
      model: "sonnet",
      effort: "medium",
      maxTurns: 60,
      tools: ["gitlab_read_merge_request", "gitlab_post_review"],
    })
  })

  it("takes Claude Code's defaults for what the agent leaves out", () => {
    const { model: _m, effort: _e, limits: _l, autonomy: _a, ...rest } = fixCi
    assert.deepStrictEqual(sessionSpecOf({ ...rest, model: "" }, runOf("fix-ci")), {
      title: "fix-ci · api",
      permissionMode: "default",
      result: { verdict: true, outputs: [] },
      canSleep: true,
      subagents: true,
    })
  })

  it("asks for the output the agent shows, and runs in the mode of its autonomy", () => {
    const spec = sessionSpecOf(
      { ...fixCi, autonomy: "auto", output: { form: "text" } },
      runOf("fix-ci"),
    )
    assert.strictEqual(spec.permissionMode, "auto")
    assert.deepStrictEqual(spec.result?.form, { form: "text" })
    assert.deepStrictEqual(
      spec.result?.outputs.map((one) => one.name),
      ["text"],
    )
  })

  it("is named after its workspace when launched on none of the targets", () => {
    assert.strictEqual(titleOf(fixCi, runOf("fix-ci")), "fix-ci · api")
  })
})
