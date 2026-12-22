import { literal } from "@daive/sdk/contracts"
import type { SeedContext } from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path } from "effect"
import { exampleFiles, folderOf, type TemplateFiles } from "../shared/examples.ts"
import { TEMPLATE_FILE_VERSION } from "../shared/template.ts"

/** « Kinds of targets »: its data comes from the script `list-targets` of the team's project. */
export const KINDS = "kinds-of-targets"

/** The example's report, plain: what Claude gives is its data. */
export const REPORT = "review-report"

/** The example's board, whose samples are merge requests. */
export const BOARD = "merge-requests"

/** The example's form, which a workflow shows. */
export const FORM = "deploy-options"

/** The example's Markdown template: a text, which the next step of a workflow reads. */
export const DESCRIPTION = "merge-request-description"

/** One whose code a hand left broken: it does not compile, and says where. */
export const BROKEN = "release-notes"

const KINDS_FILES: TemplateFiles = folderOf(
  {
    version: TEMPLATE_FILE_VERSION,
    label: "Kinds of targets",
    description: "What Daive can work on in this project, grouped by the plugin that brings it.",
    inputs: [
      {
        name: "title",
        type: "string",
        label: literal("Title"),
        default: "What I can work on",
      },
    ],
    data: { script: "list-targets" },
  },
  `import { Badge, Card, Empty, Grid, Page, Row, List, type TemplateProps } from "@daive/templates"

/** "gitlab.merge_request, linear.issue" as its kinds, by the plugin that brings them. */
const byPlugin = (kinds: string) => {
  const groups = new Map<string, string[]>()
  for (const kind of kinds.split(",").map((one) => one.trim()).filter(Boolean)) {
    const [plugin = kind, name = kind] = kind.split(".")
    groups.set(plugin, [...(groups.get(plugin) ?? []), name.replaceAll("_", " ")])
  }
  return [...groups]
}

export default function Kinds({ inputs, data }: TemplateProps<{ title: string }, { kinds?: string }>) {
  const groups = byPlugin(data.kinds ?? "")
  if (groups.length === 0) {
    return <Empty title="No kind yet">Run the script to read them.</Empty>
  }
  return (
    <Page title={inputs.title} aside={<Badge tone="info">{groups.length} sources</Badge>}>
      <Grid min={220}>
        {groups.map(([plugin, kinds]) => (
          <Card key={plugin} title={plugin}>
            <List>
              {kinds.map((kind) => (
                <Row key={kind} title={kind} />
              ))}
            </List>
          </Card>
        ))}
      </Grid>
    </Page>
  )
}
`,
  {
    team: {
      inputs: { title: "What I can work on" },
      data: { kinds: "gitlab.merge_request, linear.issue" },
    },
    empty: { inputs: {}, data: {} },
  },
)

const BROKEN_FILES: TemplateFiles = folderOf(
  {
    version: TEMPLATE_FILE_VERSION,
    label: "Release notes",
    description: "What a release changes, for those who use it.",
    inputs: [{ name: "version", type: "string", label: literal("Version"), default: "1.4.0" }],
  },
  `import { List, Page, Row } from "@daive/templates"
import { markdown } from "marked"

export default function ReleaseNotes({ inputs, data }) {
  return (
    <Page title={inputs.version}>
      <List>{(data.changes ?? []).map((one) => <Row key={one} title={markdown(one)} />)}</List>
    </Page>
  )
}
`,
  { example: { inputs: { version: "1.4.0" }, data: { changes: ["Faster lists"] } } },
)

const SEEDED: Readonly<Record<string, TemplateFiles>> = {
  [KINDS]: KINDS_FILES,
  [BOARD]: exampleFiles("board"),
  [REPORT]: exampleFiles("report"),
  [FORM]: exampleFiles("form"),
  [DESCRIPTION]: exampleFiles("description"),
  [BROKEN]: BROKEN_FILES,
}

/** Writes the folder of each seeded template, as a repository has them. */
export const seedTemplates = (seed: Pick<SeedContext, "authoredDirectory">) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    for (const [name, files] of Object.entries(SEEDED)) {
      for (const file of files) {
        const at = path.join(seed.authoredDirectory, name, file.path)
        yield* fs.makeDirectory(path.dirname(at), { recursive: true })
        yield* fs.writeFileString(at, file.content)
      }
    }
  })
