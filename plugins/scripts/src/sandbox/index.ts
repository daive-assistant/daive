import { createHash } from "node:crypto"
import { literal } from "@daive/sdk/contracts"
import { conversation, defineSandboxPlugin, type SeedContext, step } from "@daive/sdk/sandbox"
import { Clock, Effect, FileSystem, Path, Schema } from "effect"
import {
  SCRIPT_FILE,
  SCRIPT_FILE_VERSION,
  SCRIPT_PROGRAM,
  ScriptFile,
  TSCONFIG_FILE,
  TYPES_FOLDER,
} from "../shared/script.ts"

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
    'import { readMergeRequest } from "daive:gitlab"',
    "",
    "export default async function () {",
    '  if (target === null) throw new Error("Launch me on a merge request.")',
    "  const { title } = await readMergeRequest(target)",
    '  log("Reviewing " + target.label + ": " + title)',
    '  const run = await actions.launch({ kind: "agent", name: "review" }, { targets: [target] })',
    "  const ended = await runs.wait(run.id, { timeout: 1800 })",
    '  await notify({ title: "Review of " + target.label + " " + ended.status, href: ended.href })',
    "  return { status: ended.status }",
    "}",
    "",
  ].join("\n"),
}

/**
 * « Summarize »: on a merge request, it reads it with the GitLab plugin's operation, then asks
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
    'import { ask, log, operation, target } from "daive:core"',
    "",
    "export default async function () {",
    '  const read = await operation("gitlab.read_merge_request", target, {})',
    "  const summary = await ask(",
    '    "Summarize this merge request in two sentences for its reviewer.\\n\\n" + read.merge_request,',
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

/** What scripted Claude answers the question of « Summarize ». */
export const SUMMARY =
  "The merge request makes the login redirect to the `next` page instead of the home page. Its login test was updated with it."

const encodeFile = Schema.encodeSync(ScriptFile)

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
// (its data folder, per machine), so that an automation may start them alone. Written here, in the
// same format, because a sandbox entry reaches none of the plugin's services; nothing a script or
// a session can call writes it. The plugin opens the file at its first use, after the seed has
// written it, so the seed's approvals count from a fresh home's first start.

/** The approvals file, in the plugin's data folder. */
export const APPROVALS_FILE = "approvals.json"

/** The version of the approvals file. */
export const APPROVALS_VERSION = 1

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex")

/**
 * The fingerprint of each file of `folder` that counts in its digest, in the order of their paths:
 * all but the dot files and the root's `tsconfig.json`, which changes nothing of what runs.
 */
export const fingerprintsOf = (
  folder: Readonly<Record<string, string>>,
): ReadonlyArray<{ readonly path: string; readonly hash: string }> =>
  Object.entries(folder)
    .filter(([path]) => !path.startsWith(".") && path !== TSCONFIG_FILE)
    .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, text]) => ({ path, hash: sha256(text) }))

/** The digest of a folder from its files' fingerprints, as the plugin computes it. */
export const digestOf = (
  fingerprints: ReadonlyArray<{ readonly path: string; readonly hash: string }>,
): string => sha256(fingerprints.map((one) => `${one.path}\0${one.hash}\n`).join(""))

/** Writes each seeded script's folder in my scripts, then approves each as written. */
const writeScripts = (seed: SeedContext) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const at = yield* Clock.currentTimeMillis
    const approved: Record<string, unknown> = {}
    for (const script of seededScripts()) {
      const folder = folderOf(script)
      const dir = path.join(seed.authoredDirectory, script.name)
      yield* fs.makeDirectory(dir, { recursive: true })
      for (const [name, text] of Object.entries(folder)) {
        yield* fs.writeFileString(path.join(dir, name), text)
      }
      const files = fingerprintsOf(folder)
      approved[script.name] = { digest: digestOf(files), files, at }
    }
    yield* fs.makeDirectory(seed.dataDirectory, { recursive: true })
    const file = path.join(seed.dataDirectory, APPROVALS_FILE)
    yield* fs.writeFileString(
      file,
      `${JSON.stringify({ version: APPROVALS_VERSION, scripts: approved }, null, 2)}\n`,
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
 * opened for its action (`script:<name>`). `empty` writes nothing.
 */
export default defineSandboxPlugin({
  seed: (seed) => (seed.profile === "ready" ? writeScripts(seed) : Effect.void),
  conversations: [
    conversation("summarize", {
      plays: { action: `script:${SUMMARIZE.name}` },
      turns: [[step.say(SUMMARY)]],
    }),
  ],
})
