import {
  SCRIPT_FILE,
  SCRIPT_FILE_VERSION,
  SCRIPT_PROGRAM,
  type ScriptFile,
} from "@daive/plugin-scripts/shared"
import { folderOf, TEMPLATE_FILE_VERSION, type TemplateFiles } from "@daive/plugin-templates/shared"
import { literal } from "@daive/sdk/contracts"
import type { PageDocument } from "../shared/page.ts"

/** GitLab's merge request, named as text: the plugin does not depend on it. */
export const MERGE_REQUEST = "gitlab.merge_request"

/** « Tell my team »: its view and its script have its name. */
export const TELL = "tell-my-team"
/** The same view and script, opened from a merge request, whose title fills the form in. */
export const TELL_ABOUT = "tell-about-a-merge-request"
/** What Daive can work on: a view without a form, that Templates and Scripts seed. */
export const KINDS = "what-i-can-work-on"

export const PAGES: Readonly<Record<string, PageDocument>> = {
  [TELL]: {
    version: 1,
    title: "Tell my team",
    description: "I say what changed, and get a short message to send.",
    icon: "megaphone",
    color: "teal",
    view: TELL,
    script: TELL,
  },
  [TELL_ABOUT]: {
    version: 1,
    title: "Tell my team about it",
    description: "A short message about this merge request, its title filled in.",
    icon: "megaphone",
    color: "teal",
    target: MERGE_REQUEST,
    view: TELL,
    inputs: { what: { field: "title" } },
    script: TELL,
  },
  [KINDS]: {
    version: 1,
    title: "What I can work on",
    description: "The kinds of targets Daive knows here, read each time I open it.",
    color: "sky",
    view: "kinds-of-targets",
  },
}

/** How long a message may be: past it, the script fails, and the page says why. */
export const LONGEST = 200

export const TELL_VIEW: TemplateFiles = folderOf(
  {
    version: TEMPLATE_FILE_VERSION,
    label: "Tell my team",
    description: "What changed, and whether my team must do something.",
    inputs: [
      {
        name: "what",
        type: "string",
        label: literal("What changed"),
        required: false,
        default: "",
      },
    ],
    outputs: [
      { name: "what", type: "string", label: literal("What changed"), description: "In my words." },
      {
        name: "act",
        type: "boolean",
        label: literal("They must act"),
        description: "Whether the team must do something.",
      },
    ],
  },
  `import { Button, Card, CheckField, Page, type TemplateProps, TextField } from "@daive/templates"
import { useState } from "react"

interface Values {
  what: string
  act: boolean
}

export default function Tell({ inputs, onSuccess }: TemplateProps<{ what?: string }, {}, Values>) {
  const [what, setWhat] = useState(inputs.what ?? "")
  const [act, setAct] = useState(false)
  const [tried, setTried] = useState(false)
  const missing = what.trim() === ""
  const send = () => {
    setTried(true)
    if (!missing) onSuccess({ what: what.trim(), act })
  }
  return (
    <Page>
      <Card>
        <div className="flex flex-col gap-4">
          <TextField
            label="What changed"
            multiline
            value={what}
            onChange={setWhat}
            placeholder="The login page keeps the address it came from"
            error={tried && missing ? "Say what changed" : undefined}
          />
          <CheckField label="My team must do something" checked={act} onChange={setAct} />
        </div>
      </Card>
      <div className="flex justify-end">
        <Button primary onClick={send}>
          Write the message
        </Button>
      </div>
    </Page>
  )
}
`,
  {
    filled: { inputs: { what: "The login page keeps the address it came from" }, data: {} },
    empty: { inputs: {}, data: {} },
  },
)

const TELL_SCRIPT: ScriptFile = {
  version: SCRIPT_FILE_VERSION,
  title: "Tell my team",
  description: "Writes a short message about a change.",
  inputs: [
    { name: "what", type: "string", label: literal("What changed") },
    { name: "act", type: "boolean", label: literal("They must act"), default: false },
  ],
  outputs: [
    {
      name: "message",
      type: "markdown",
      label: literal("Message"),
      description: "What to send to the team.",
    },
  ],
  bindings: [],
  placement: { _tag: "NoWorkspace" },
  effects: "read",
}

const TELL_CODE = `export default async function (input: { what: string; act: boolean }) {
  if (input.what.length > ${LONGEST}) {
    throw new Error("A message is ${LONGEST} characters at most: this one has " + input.what.length + ".")
  }
  const todo = input.act ? "**To do:** pull and run the migrations." : "Nothing to do on your side."
  return { message: input.what + "\\n\\n" + todo }
}
`

/** The folder of a script, by path. */
export const scriptFolder = (file: ScriptFile, code: string): Readonly<Record<string, string>> => ({
  [SCRIPT_FILE]: `${JSON.stringify(file, null, 2)}\n`,
  [SCRIPT_PROGRAM]: code,
})

export const TELL_FOLDER = scriptFolder(TELL_SCRIPT, TELL_CODE)

/** « Write a release note », as Claude writes it with me; `breaking`: once I asked for the box. */
export const releaseNote = (breaking: boolean) => {
  const page: PageDocument = {
    version: 1,
    title: "Write a release note",
    description: "The version and what changes in it, as a note to publish.",
    icon: "rocket",
    color: "orange",
  }
  const view = folderOf(
    {
      version: TEMPLATE_FILE_VERSION,
      label: "Release note",
      description: "A version, and what changes in it.",
      inputs: [],
      outputs: [
        { name: "version", type: "string", label: literal("Version"), description: "As in 1.4.0." },
        {
          name: "changes",
          type: "string",
          label: literal("Changes"),
          description: "One per line.",
        },
        ...(breaking
          ? [
              {
                name: "breaking",
                type: "boolean" as const,
                label: literal("Breaking"),
                description: "Whether an update needs a change on the other side.",
              },
            ]
          : []),
      ],
    },
    `import { Button, Card, ${breaking ? "CheckField, " : ""}Page, type TemplateProps, TextField } from "@daive/templates"
import { useState } from "react"

interface Values {
  version: string
  changes: string${breaking ? "\n  breaking: boolean" : ""}
}

export default function ReleaseNote({ onSuccess }: TemplateProps<{}, {}, Values>) {
  const [version, setVersion] = useState("")
  const [changes, setChanges] = useState("")
${breaking ? "  const [breaking, setBreaking] = useState(false)\n" : ""}  const missing = version.trim() === "" || changes.trim() === ""
  return (
    <Page>
      <Card>
        <div className="flex flex-col gap-4">
          <TextField label="Version" value={version} onChange={setVersion} placeholder="1.4.0" />
          <TextField label="Changes" multiline value={changes} onChange={setChanges} help="One per line." />
${breaking ? '          <CheckField label="Breaking change" checked={breaking} onChange={setBreaking} />\n' : ""}        </div>
      </Card>
      <div className="flex justify-end">
        <Button primary disabled={missing} onClick={() => onSuccess({ version, changes${breaking ? ", breaking" : ""} })}>
          Write the note
        </Button>
      </div>
    </Page>
  )
}
`,
    { empty: { inputs: {}, data: {} } },
  )
  const script = scriptFolder(
    {
      version: SCRIPT_FILE_VERSION,
      title: "Write a release note",
      description: "Writes a release note from a version and its changes.",
      inputs: [
        { name: "version", type: "string", label: literal("Version") },
        { name: "changes", type: "string", label: literal("Changes") },
        ...(breaking
          ? [
              {
                name: "breaking",
                type: "boolean" as const,
                label: literal("Breaking"),
                default: false,
              },
            ]
          : []),
      ],
      outputs: [
        {
          name: "note",
          type: "markdown",
          label: literal("Release note"),
          description: "To publish.",
        },
      ],
      bindings: [],
      placement: { _tag: "NoWorkspace" },
      effects: "read",
    },
    `export default async function (input: { version: string; changes: string${breaking ? "; breaking: boolean" : ""} }) {
  if (!/^\\d+\\.\\d+\\.\\d+$/.test(input.version.trim())) {
    throw new Error("A version is three numbers, as in 1.4.0: this one is " + input.version + ".")
  }
  const changes = input.changes.split("\\n").map((one) => one.trim()).filter(Boolean)
  const lines = ["## " + input.version.trim(), ""${breaking ? ', ...(input.breaking ? ["**Breaking change.**", ""] : [])' : ""}]
  return { note: [...lines, ...changes.map((one) => "- " + one)].join("\\n") }
}
`,
  )
  return { page, view, script }
}
