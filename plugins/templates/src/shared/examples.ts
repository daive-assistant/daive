import { literal } from "@daive/sdk/contracts"
import { TemplatesMessages } from "../messages.ts"
import {
  MARKDOWN_FILE,
  type Sample,
  TEMPLATE_FILE,
  TEMPLATE_FILE_VERSION,
  type TemplateFile,
  VIEW_FILE,
} from "./template.ts"

/** The files of a template, by path from its folder. */
export type TemplateFiles = ReadonlyArray<{ readonly path: string; readonly content: string }>

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

/** A template as its folder holds it: its description, its view or its text, its samples. */
export const folderOf = (
  file: TemplateFile,
  view: string,
  samples: Readonly<Record<string, Sample>>,
): TemplateFiles => [
  { path: TEMPLATE_FILE, content: json(file) },
  { path: file.format === "markdown" ? MARKDOWN_FILE : VIEW_FILE, content: view },
  ...Object.entries(samples).map(([name, sample]) => ({
    path: `fixtures/${name}.json`,
    content: json(sample),
  })),
]

/** A new template with nothing in it yet: it compiles and shows one input. */
export const blankFiles = (label = ""): TemplateFiles =>
  folderOf(
    {
      version: TEMPLATE_FILE_VERSION,
      label,
      description: "",
      inputs: [{ name: "title", type: "string", label: literal("Title"), default: "My view" }],
    },
    `import { Empty, Page, type TemplateProps } from "@daive/templates"

export default function View({ inputs }: TemplateProps<{ title: string }>) {
  return (
    <Page title={inputs.title}>
      <Empty title="Nothing here yet">Write what this view shows in src/index.tsx.</Empty>
    </Page>
  )
}
`,
    { example: { inputs: { title: "My view" }, data: {} } },
  )

/** A new Markdown template with nothing in it yet: it says its one input. */
export const blankMarkdown = (label = ""): TemplateFiles =>
  folderOf(
    {
      version: TEMPLATE_FILE_VERSION,
      label,
      description: "",
      format: "markdown",
      inputs: [{ name: "title", type: "string", label: literal("Title"), default: "My text" }],
    },
    "# {{ inputs.title }}\n",
    { example: { inputs: { title: "My text" } } },
  )

const DESCRIPTION: TemplateFiles = folderOf(
  {
    version: TEMPLATE_FILE_VERSION,
    label: "Merge request description",
    description:
      "The description of a merge request: what changes, its review app, its features and its variables.",
    format: "markdown",
    inputs: [
      { name: "summary", type: "markdown", label: literal("What changes") },
      {
        name: "url",
        type: "string",
        label: literal("Address of the review app"),
        required: false,
      },
      {
        name: "features",
        type: {
          list: {
            record: { name: "string", checked: "boolean" },
            required: ["name", "checked"],
          },
        },
        label: literal("Features"),
        help: literal("Each one a checkbox, checked when it is on."),
        required: false,
      },
      {
        name: "variables",
        type: { list: { record: { name: "string", value: "string" }, required: ["name"] } },
        label: literal("Variables"),
        required: false,
      },
    ],
  },
  `## What changes

{{ inputs.summary }}

## Review app

{{#if inputs.url}}
It runs at {{ inputs.url }}.
{{else}}
There is none for this branch.
{{/if}}
{{#if inputs.features}}

### Features

{{#each inputs.features as feature}}
- [{{#if feature.checked}}x{{else}} {{/if}}] {{ feature.name }}
{{/each}}
{{/if}}
{{#if inputs.variables}}

### Variables

| Name | Value |
| --- | --- |
{{#each inputs.variables as variable}}
| {{ variable.name }} | {{ variable.value }} |
{{/each}}
{{/if}}
`,
  {
    review: {
      inputs: {
        summary:
          "The total counts the lines with a discount.\n\n- One rounding, at the end\n- Two tests",
        url: "https://review-42.example.com",
        features: [
          { name: "Demo data", checked: true },
          { name: "New checkout", checked: false },
        ],
        variables: [
          { name: "LOG_LEVEL", value: "debug" },
          { name: "FEATURE_FLAGS", value: "a|b" },
        ],
      },
    },
    empty: { inputs: { summary: "One typo in the readme." } },
  },
)

const STAT: TemplateFiles = folderOf(
  {
    version: TEMPLATE_FILE_VERSION,
    label: "Numbers at a glance",
    description: "A few numbers side by side, each with a word about it, and how they compare.",
    inputs: [
      { name: "title", type: "string", label: literal("Title"), default: "This week" },
      {
        name: "compare",
        type: "boolean",
        label: literal("Compare them"),
        help: literal("Draws the numbers as bars under them."),
        default: true,
      },
    ],
  },
  `import { Bars, Empty, Grid, Page, Section, Stat, type TemplateProps, type Tone } from "@daive/templates"

interface Item {
  label: string
  value: number
  hint?: string
  tone?: Tone
}

export default function Numbers({
  inputs,
  data,
}: TemplateProps<{ title: string; compare: boolean }, { items?: Item[] }>) {
  const items = data.items ?? []
  return (
    <Page title={inputs.title}>
      {items.length === 0 ? (
        <Empty title="No number yet">Its data gives items, each with a label and a value.</Empty>
      ) : (
        <Grid min={160}>
          {items.map((item) => (
            <Stat key={item.label} {...item} />
          ))}
        </Grid>
      )}
      {inputs.compare && items.length > 1 ? (
        <Section title="Side by side">
          <Bars label={inputs.title} items={items} />
        </Section>
      ) : null}
    </Page>
  )
}
`,
  {
    week: {
      inputs: { title: "This week", compare: true },
      data: {
        items: [
          { label: "Merged", value: 14, hint: "4 more than last week", tone: "success" },
          {
            label: "Waiting for a review",
            value: 6,
            hint: "The oldest for 3 days",
            tone: "waiting",
          },
          { label: "Failed pipelines", value: 2, hint: "Both on the same test", tone: "danger" },
        ],
      },
    },
    empty: { inputs: { title: "This week" }, data: {} },
  },
)

const REPORT: TemplateFiles = folderOf(
  {
    version: TEMPLATE_FILE_VERSION,
    label: "Report",
    description:
      "What was found, section by section: a summary, the findings by severity, what is next.",
    inputs: [{ name: "title", type: "string", label: literal("Title") }],
  },
  `import { useState } from "react"
import { Badge, Button, Empty, List, Note, Page, Row, Section, type TemplateProps, type Tone } from "@daive/templates"

type Severity = "blocking" | "important" | "minor"

interface Finding {
  title: string
  detail?: string
  severity: Severity
  where?: string
}

const TONES: Record<Severity, Tone> = { blocking: "danger", important: "warning", minor: "neutral" }
const LEVELS: Severity[] = ["blocking", "important", "minor"]

export default function Report({
  inputs,
  data,
}: TemplateProps<{ title: string }, { summary?: string; findings?: Finding[]; next?: string[] }>) {
  const [only, setOnly] = useState<Severity | null>(null)
  const findings = data.findings ?? []
  const shown = findings.filter((one) => only === null || one.severity === only)
  return (
    <Page title={inputs.title}>
      {data.summary ? <Note title="In short">{data.summary}</Note> : null}
      <Section
        title="Findings"
        aside={
          <span className="flex gap-1.5">
            {LEVELS.map((level) => (
              <Button key={level} pressed={only === level} onClick={() => setOnly(only === level ? null : level)}>
                {level} {findings.filter((one) => one.severity === level).length}
              </Button>
            ))}
          </span>
        }
      >
        {shown.length === 0 ? (
          <Empty title="Nothing found" />
        ) : (
          <List>
            {shown.map((one) => (
              <Row
                key={one.title}
                title={one.title}
                detail={
                  <>
                    {one.detail}
                    {one.where ? <code className="ml-1 font-mono text-mono-sm">{one.where}</code> : null}
                  </>
                }
                aside={<Badge tone={TONES[one.severity]}>{one.severity}</Badge>}
              />
            ))}
          </List>
        )}
      </Section>
      {data.next && data.next.length > 0 ? (
        <Section title="What is next">
          <ol className="list-decimal space-y-1 pl-5 text-body text-primary">
            {data.next.map((one) => (
              <li key={one}>{one}</li>
            ))}
          </ol>
        </Section>
      ) : null}
    </Page>
  )
}
`,
  {
    review: {
      inputs: { title: "Review of the login redirect" },
      data: {
        summary: "The redirect works, but it trusts an address it is given.",
        findings: [
          {
            title: "The next page is not checked",
            detail: "Anyone can send a link that leads outside once signed in.",
            severity: "blocking",
            where: "src/login.ts:42",
          },
          { title: "The test covers one case", severity: "important", where: "test/login.test.ts" },
          {
            title: "A comment says the old behaviour",
            severity: "minor",
            where: "src/login.ts:12",
          },
        ],
        next: ["Accept paths of this site alone", "Test an address of another site"],
      },
    },
  },
)

/** The view of the board, which the sandbox's template with a script shows too. */
export const BOARD_VIEW = `import { Badge, Board, Card, Column, Empty, Page, type TemplateProps, type Tone } from "@daive/templates"

interface MergeRequest {
  reference: string
  title: string
  author?: string
  state: "review" | "failing" | "ready" | "draft"
  labels?: string[]
}

const COLUMNS: { state: MergeRequest["state"]; title: string; tone: Tone }[] = [
  { state: "failing", title: "Failing", tone: "danger" },
  { state: "review", title: "Waiting for a review", tone: "waiting" },
  { state: "ready", title: "Ready to merge", tone: "success" },
  { state: "draft", title: "Drafts", tone: "neutral" },
]

export default function MergeRequests({
  inputs,
  data,
}: TemplateProps<{ drafts?: boolean }, { merge_requests?: MergeRequest[] }>) {
  const all = data.merge_requests ?? []
  const columns = COLUMNS.filter((one) => one.state !== "draft" || inputs.drafts)
  return (
    <Page title="Open merge requests" description={\`\${all.length} open\`}>
      {all.length === 0 ? (
        <Empty title="No merge request is open" />
      ) : (
        <Board>
          {columns.map((column) => {
            const cards = all.filter((one) => one.state === column.state)
            return (
              <Column key={column.state} title={column.title} tone={column.tone} count={cards.length}>
                {cards.map((one) => (
                  <Card key={one.reference}>
                    <p className="text-body font-medium text-primary">{one.title}</p>
                    <p className="mt-1 text-small text-secondary">
                      <span className="font-mono">{one.reference}</span>
                      {one.author ? \` · \${one.author}\` : null}
                    </p>
                    {one.labels && one.labels.length > 0 ? (
                      <p className="mt-2 flex flex-wrap gap-1">
                        {one.labels.map((label) => (
                          <Badge key={label}>{label}</Badge>
                        ))}
                      </p>
                    ) : null}
                  </Card>
                ))}
              </Column>
            )
          })}
        </Board>
      )}
    </Page>
  )
}
`

const BOARD: TemplateFiles = folderOf(
  {
    version: TEMPLATE_FILE_VERSION,
    label: "Board of merge requests",
    description:
      "The open merge requests in columns: failing, waiting for a review, ready, drafts.",
    inputs: [{ name: "drafts", type: "boolean", label: literal("Show drafts"), default: true }],
  },
  BOARD_VIEW,
  {
    sprint: {
      inputs: { drafts: true },
      data: {
        merge_requests: [
          {
            reference: "web!12",
            title: "Keep the page after signing in",
            author: "ada",
            state: "review",
            labels: ["login"],
          },
          {
            reference: "api!42",
            title: "Fix the total of an empty cart",
            author: "grace",
            state: "failing",
            labels: ["bug"],
          },
          {
            reference: "api!40",
            title: "Answer with the reason of a refusal",
            author: "alan",
            state: "ready",
          },
          { reference: "web!15", title: "Try another menu", author: "ada", state: "draft" },
        ],
      },
    },
    empty: { inputs: {}, data: { merge_requests: [] } },
  },
)

const FORM: TemplateFiles = folderOf(
  {
    version: TEMPLATE_FILE_VERSION,
    label: "Deploy options",
    description: "Asks where to deploy and with which options, for a workflow.",
    inputs: [
      {
        name: "environment",
        type: "string",
        label: literal("Environment"),
        required: false,
      },
      {
        name: "options",
        type: { list: "string" },
        label: literal("Options already on"),
        required: false,
        default: [],
      },
    ],
    outputs: [
      {
        name: "environment",
        type: "string",
        label: literal("Environment"),
        description: "Where to deploy.",
      },
      {
        name: "options",
        type: { list: "string" },
        label: literal("Options"),
        description: "The options that are on.",
      },
    ],
  },
  `import { Button, Card, CheckField, Page, type TemplateProps, TextField } from "@daive/templates"
import { useState } from "react"

const OPTIONS = [
  { name: "fixtures", label: "Load the fixtures", help: "Slower to start." },
  { name: "tracking", label: "Turn the tracking on", help: "Events go to the test project." },
]

interface Values {
  environment: string
  options: string[]
}

export default function DeployOptions({
  inputs,
  onSuccess,
  onError,
}: TemplateProps<Partial<Values>, {}, Values>) {
  const [environment, setEnvironment] = useState(inputs.environment ?? "")
  const [options, setOptions] = useState(inputs.options ?? [])
  const [tried, setTried] = useState(false)
  const missing = environment.trim() === ""
  const send = () => {
    setTried(true)
    if (!missing) onSuccess({ environment: environment.trim(), options })
  }
  return (
    <Page title="Deploy options" description="What this deployment starts with.">
      <Card>
        <div className="flex flex-col gap-4">
          <TextField
            label="Environment"
            value={environment}
            onChange={setEnvironment}
            placeholder="review-42"
            error={tried && missing ? "Say where to deploy" : undefined}
          />
          {OPTIONS.map((one) => (
            <CheckField
              key={one.name}
              label={one.label}
              help={one.help}
              checked={options.includes(one.name)}
              onChange={(on) =>
                setOptions(on ? [...options, one.name] : options.filter((it) => it !== one.name))
              }
            />
          ))}
        </div>
      </Card>
      <div className="flex justify-end gap-2">
        <Button onClick={() => onError({ code: "given-up", message: "No deployment this time" })}>
          Do not deploy
        </Button>
        <Button primary onClick={send}>
          Deploy
        </Button>
      </div>
    </Page>
  )
}
`,
  {
    filled: { inputs: { environment: "review-42", options: ["fixtures"] }, data: {} },
    empty: { inputs: {}, data: {} },
  },
)

/** The examples a new template may start from. */
export const EXAMPLES = [
  {
    id: "board",
    label: TemplatesMessages.text("example.board"),
    detail: TemplatesMessages.text("example.board.detail"),
    files: BOARD,
  },
  {
    id: "report",
    label: TemplatesMessages.text("example.report"),
    detail: TemplatesMessages.text("example.report.detail"),
    files: REPORT,
  },
  {
    id: "stat",
    label: TemplatesMessages.text("example.stat"),
    detail: TemplatesMessages.text("example.stat.detail"),
    files: STAT,
  },
  {
    id: "form",
    label: TemplatesMessages.text("example.form"),
    detail: TemplatesMessages.text("example.form.detail"),
    files: FORM,
  },
  {
    id: "description",
    label: TemplatesMessages.text("example.description"),
    detail: TemplatesMessages.text("example.description.detail"),
    files: DESCRIPTION,
  },
] as const

export type ExampleId = (typeof EXAMPLES)[number]["id"]

const FILES: Readonly<Record<ExampleId, TemplateFiles>> = {
  board: BOARD,
  report: REPORT,
  stat: STAT,
  form: FORM,
  description: DESCRIPTION,
}

/** The files of the example `id`. */
export const exampleFiles = (id: ExampleId): TemplateFiles => FILES[id]
