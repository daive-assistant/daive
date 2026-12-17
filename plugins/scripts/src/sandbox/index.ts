import { createHash } from "node:crypto"
import { literal } from "@daive/sdk/contracts"
import { conversation, defineSandboxPlugin, type SeedContext, step } from "@daive/sdk/sandbox"
import { Clock, Effect, FileSystem, Path, Schema } from "effect"
import {
  APPROVALS_FILE,
  APPROVALS_VERSION,
  type Approval,
  ApprovalsFile,
  approvalOfFolder,
  DIGEST_HASH,
  fingerprintsOfTexts,
} from "../shared/folderDigest.ts"
import {
  SCRIPT_FILE,
  SCRIPT_FILE_VERSION,
  SCRIPT_PROGRAM,
  ScriptFile,
  TSCONFIG_FILE,
  TYPES_FOLDER,
} from "../shared/script.ts"

const encodeFile = Schema.encodeSync(ScriptFile)

/**
 * The GitLab plugin's kind of target and its read, named as text: the scripts plugin does not
 * depend on it. Without that plugin, the seeded scripts show the catalog's issue and never start.
 */
const MERGE_REQUEST = "gitlab.merge_request"

/** A script the `ready` profile writes, as the person would have saved it in Daive's editor. */
export interface SeededScript {
  readonly name: string
  readonly file: ScriptFile
  /** `script.ts`. */
  readonly code: string
}

/**
 * « Review and tell me »: on a merge request, it reads it through the GitLab plugin's module, has
 * the agent `review` review it as a step of its run, waits for that run to end, and tells me how
 * it ended. The agent's review still asks me before it leaves.
 */
export const REVIEW_AND_TELL: SeededScript = {
  name: "review-and-tell",
  file: {
    version: SCRIPT_FILE_VERSION,
    title: "Review and tell me",
    description:
      "Has the review agent review a merge request, waits for it, and tells me how it ended.",
    inputs: [],
    outputs: [
      {
        name: "status",
        type: "string",
        label: literal("Review"),
        description: "How the review agent's run ended.",
      },
    ],
    bindings: [{ kind: MERGE_REQUEST }],
    effects: "external",
  },
  code: [
    'import { actions, log, notify, runs, target } from "daive:core"',
    'import { getMergeRequest } from "daive:gitlab"',
    "",
    "export default async function () {",
    '  if (target === null) throw new Error("Launch me on a merge request.")',
    "  const { title } = await getMergeRequest(target)",
    '  log("Reviewing " + target.label + ": " + title)',
    '  const run = await actions.launch({ kind: "agent", name: "review" }, { targets: [target] })',
    "  const ended = await runs.wait(run.id)",
    '  await notify({ title: "Review of " + target.label + " " + ended.status, href: ended.href })',
    "  return { status: ended.status }",
    "}",
    "",
  ].join("\n"),
}

/**
 * « Summarize »: on a merge request, it reads it with the GitLab plugin's function, then asks
 * Claude for a summary, which is its output.
 */
export const SUMMARIZE: SeededScript = {
  name: "summarize",
  file: {
    version: SCRIPT_FILE_VERSION,
    title: "Summarize",
    description: "Asks Claude for a two-sentence summary of a merge request.",
    inputs: [],
    outputs: [
      {
        name: "summary",
        type: "text",
        label: literal("Summary"),
        description: "What the merge request changes, in two sentences.",
        // Claude wrote it from what the merge request's authors wrote.
        trust: "team",
      },
    ],
    bindings: [{ kind: MERGE_REQUEST }],
    effects: "read",
  },
  code: [
    'import { ask, log, target } from "daive:core"',
    'import { getMergeRequest } from "daive:gitlab"',
    "",
    "export default async function () {",
    "  const { title, description } = await getMergeRequest(target)",
    "  const summary = await ask(",
    '    "Summarize this merge request in two sentences for its reviewer.\\n\\n" + title + "\\n\\n" + description,',
    "  )",
    "  log(summary)",
    "  return { summary }",
    "}",
    "",
  ].join("\n"),
}

/**
 * « List the kinds of targets »: launched on a workspace, it lists the kinds of targets Daive
 * knows. It needs neither Claude nor another plugin: what proves an installed Daive runs a script.
 */
export const LIST_TARGETS: SeededScript = {
  name: "list-targets",
  file: {
    version: SCRIPT_FILE_VERSION,
    title: "List the kinds of targets",
    description: "Lists the kinds of targets Daive knows now.",
    inputs: [],
    outputs: [
      {
        name: "kinds",
        type: "string",
        label: literal("Kinds"),
        description: "The kinds of targets, separated by commas.",
      },
    ],
    bindings: [],
    effects: "read",
  },
  code: [
    'import { targets } from "daive:core"',
    "",
    "export default async function () {",
    "  const kinds = await targets.kinds()",
    '  return { kinds: kinds.map((one) => one.kind).join(", ") }',
    "}",
    "",
  ].join("\n"),
}

/** The scripts the `ready` profile writes. */
export const seededScripts = (): ReadonlyArray<SeededScript> => [
  REVIEW_AND_TELL,
  SUMMARIZE,
  LIST_TARGETS,
]

/**
 * « Count my open merge requests », as Claude writes it with me in a draft (`AUTHOR_CONVERSATION`):
 * it reads the GitLab plugin's store, calls nothing and writes nothing. Not seeded: I test it from
 * the editor, then save it under this name.
 */
export const COUNT_OPEN: SeededScript = {
  name: "count-open",
  file: {
    version: SCRIPT_FILE_VERSION,
    title: "Count my open merge requests",
    description: "Counts the open merge requests Daive keeps of GitLab.",
    inputs: [],
    outputs: [
      {
        name: "count",
        type: "number",
        label: literal("Open"),
        description: "How many merge requests are open.",
      },
    ],
    bindings: [],
    effects: "read",
  },
  code: [
    'import { log } from "daive:core"',
    'import { store } from "daive:gitlab"',
    "",
    "export default async function () {",
    '  const count = await store.merge_request.count({ where: { state: "opened" } })',
    '  log(count + " open merge requests")',
    "  return { count }",
    "}",
    "",
  ].join("\n"),
}

/**
 * Claude writing a script with me, docked beside the editor, as every session of the scripts'
 * Author plays it in the sandbox: it checks its folder, reads the modules, writes « Count my open
 * merge requests » in it (`script.json`, then `script.ts`) and checks it again. It runs nothing: I
 * test it from the editor, and save it.
 */
export const AUTHOR_CONVERSATION = conversation("script-author", {
  plays: { origin: { plugin: "scripts", kind: "author" } },
  turns: [
    [
      step.callDaive("scripts_check_script", {}),
      step.callDaive("scripts_read_modules", {}),
      step.say(
        "I write a script that counts the open merge requests Daive keeps of GitLab: it reads the store and writes nothing.",
      ),
      step.writeFile(
        SCRIPT_FILE,
        `${JSON.stringify(
          { $schema: `../${TYPES_FOLDER}/script.schema.json`, ...encodeFile(COUNT_OPEN.file) },
          null,
          2,
        )}\n`,
      ),
      step.writeFile(SCRIPT_PROGRAM, COUNT_OPEN.code),
      step.callDaive("scripts_check_script", {}),
      step.say(
        "It is ready: it declares no write, so nothing it does asks you. Test it from the editor, then save it.",
      ),
    ],
  ],
})

/** What scripted Claude answers the question of « Summarize ». */
export const SUMMARY =
  "The merge request makes the login redirect to the `next` page instead of the home page. Its login test was updated with it."

/**
 * The files of the folder of `script`, by path, as Daive's editor saves them: `script.json` with
 * its schema first, the program, and the one committed line that points the editors at `.types`.
 */
export const folderOf = (script: SeededScript): Readonly<Record<string, string>> => ({
  [SCRIPT_FILE]: `${JSON.stringify(
    { $schema: `../${TYPES_FOLDER}/script.schema.json`, ...encodeFile(script.file) },
    null,
    2,
  )}\n`,
  [SCRIPT_PROGRAM]: script.code,
  [TSCONFIG_FILE]: `${JSON.stringify({ extends: `../${TYPES_FOLDER}/${script.name}.json` })}\n`,
})

// --- The approvals ------------------------------------------------------------------------------
// The seed approves its scripts as I would by saving them, in the file the plugin keeps them in
// (its data folder, per machine), so that an automation may start them alone. Written here because
// a sandbox entry reaches none of the plugin's services; what counts in a folder, its digest and
// the file's schema are the plugin's own (`shared/folderDigest.ts`), only the hash is Node's here.
// Nothing a script or a session can call writes it. The plugin opens the file at its first use,
// after the seed has written it, so the seed's approvals count from a fresh home's first start.

const sha256 = (data: string | Uint8Array): string =>
  createHash(DIGEST_HASH).update(data).digest("hex")

const encodeApprovals = Schema.encodeSync(ApprovalsFile)

/** Writes each seeded script's folder in my scripts, then approves each as written. */
const writeScripts = (seed: SeedContext) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const at = yield* Clock.currentTimeMillis
    const approved: Record<string, Approval> = {}
    for (const script of seededScripts()) {
      const folder = folderOf(script)
      const dir = path.join(seed.authoredDirectory, script.name)
      yield* fs.makeDirectory(dir, { recursive: true })
      for (const [name, text] of Object.entries(folder)) {
        yield* fs.writeFileString(path.join(dir, name), text)
      }
      approved[script.name] = approvalOfFolder(fingerprintsOfTexts(folder, sha256), at, sha256)
    }
    yield* fs.makeDirectory(seed.dataDirectory, { recursive: true })
    const file = path.join(seed.dataDirectory, APPROVALS_FILE)
    yield* fs.writeFileString(
      file,
      `${JSON.stringify(encodeApprovals({ version: APPROVALS_VERSION, scripts: approved }), null, 2)}\n`,
      { mode: 0o600 },
    )
    yield* fs.chmod(file, 0o600)
  })

/**
 * Scripts in the sandbox: `ready` writes « Review and tell me », « Summarize » and « List the
 * kinds of targets » in my scripts (the sandbox's authored folder, never a project) and approves
 * them. The agent « Review a merge
 * request » that the first launches is the agents plugin's, played by its conversation. The
 * question « Summarize » asks Claude is played by `summarize`: a session a script's run opens is
 * opened for its action (`script:<name>`). Claude docked beside the editor writes « Count my open
 * merge requests » (`script-author`). `empty` writes nothing.
 */
export default defineSandboxPlugin({
  seed: (seed) => (seed.profile === "ready" ? writeScripts(seed) : Effect.void),
  conversations: [
    conversation("summarize", {
      plays: { action: `script:${SUMMARIZE.name}` },
      turns: [[step.say(SUMMARY)]],
    }),
    AUTHOR_CONVERSATION,
  ],
})
