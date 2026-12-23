import {
  draftLabelOf,
  draftOfLabel,
  isUnderWay,
  Refused,
  type SessionSummary,
  TYPE_GUIDE,
  VARIABLES_MODULE,
} from "@daive/sdk/contracts"
import {
  authorSessions,
  Catalog,
  DRAFT_DAIVE_FOLDER,
  PluginSettings,
  Sessions,
  SessionTools,
} from "@daive/sdk/server"
import { Effect, FileSystem, Layer, Path } from "effect"
import { ScriptMessages } from "../../messages.ts"
import { CLAUDE_CODE_CHOICE, ScriptsPlugin } from "../../shared/plugin.ts"
import {
  SCRIPT_FILE,
  SCRIPT_LIMITS,
  SCRIPT_PROGRAM,
  type ScriptFile,
  type ScriptInfo,
  secretsOf,
  writesOf,
} from "../../shared/script.ts"
import { englishReader } from "../domain/calls.ts"
import { PLUGIN_ID, scriptDraftRoute, scriptEditorRoute } from "../domain/routes.ts"
import { FOREIGN_HASH } from "../domain/scriptFolder.ts"
import { functionsNow, withWritesIssues } from "./declaredWrites.ts"
import { EditorFiles, RUNTIME_MODULE_FILES } from "./EditorFiles.ts"
import { AUTHOR_KIND, ScriptDrafts } from "./ScriptDrafts.ts"
import { readScriptFolder, Scripts } from "./Scripts.ts"
import {
  daiveImportsOf,
  isTypeScriptPath,
  NOT_CHECKED,
  syntaxProblem,
  unknownModuleProblem,
} from "./scriptCheck.ts"
import { variablesNow } from "./variables.ts"

/** The full name of one of the Author's tools, as the model sees it after `mcp__daive__`. */
const toolOf = (name: keyof typeof ScriptsPlugin.tools) => ScriptsPlugin.tools[name].fullName

/** The tools of the Author: it reads my scripts and Daive's modules, and checks its own folder. */
export const AUTHOR_TOOLS = ["list_scripts", "read_script", "read_modules", "check_script"] as const

/**
 * What the Author reads of a script, in English (a model reads it): its folder, its two files
 * field by field, and how its program reaches Daive. An author gets no tool of the core: what it
 * needs of Daive is here and in its tools.
 */
export const SCRIPT_REFERENCE = `A script is a folder: \`script.json\` says what it is, \`script.ts\` is its program, and it may hold other files its program imports (helpers in TypeScript, data). Daive launches it as a run: by hand from a menu, on a target, on a workspace or on nothing, or from an automation I made.

\`script.json\` (version 1):
- version: 1.
- title: optional, what menus show (the folder's name without it). description: one sentence of what it does, required.
- inputs: [{ name, type, label: { literal }, required? }]. name: lower case, digits and _. type: see Types. Each reaches the program by name in its first argument.
- outputs: [{ name, type, label: { literal }, description, required? }]: read from what the program returns, by name. description is in English. type: see Types; what the program returns is checked against it, at any depth.
- bindings: [{ kind, inputs? }]: the kinds of target it launches from (e.g. "gitlab.merge_request"); inputs maps an input to { from: "target" } (the target itself) or { from: "target", field: "<field>" }. None: it launches on a workspace, or on nothing when it needs none (placement).
- example: a value for each input, by name, as \`{ "since": "7 days" }\`: what "Test" starts with. Give realistic ones; an input left out gets one made up from its type. Nothing else reads it, so never a secret nor anything private: it goes in git.
- workspaces: [{ "repo": "<host/path>" or null, "name": "<name>" }]: the only workspaces it is offered and launched in; only when the person asks for it. Leave it out for all of them.
- inMenus: false keeps it out of the actions its targets offer, for a script only other actions or sessions launch; only when the person asks for it. Leave it out otherwise.
- placement: { _tag: "Here" } (the workspace's folder, the default), { _tag: "Isolated", name?: "<input>" } (a worktree of its own) { _tag: "TargetBranch" } (a worktree on the target's branch), or { _tag: "NoWorkspace" } (it needs no workspace: nobody is asked for one, and it runs in an empty folder of its own that goes with the run). Prefer NoWorkspace for a script that touches no file of a repository and runs no git: it only calls plugins' functions, reads stores, asks Claude or computes. With it, leave out workspaces, a binding of kind "workspace" and any input filled from the workspace.
- effects: "read" (it changes nothing), "local" (it changes files here) or "external" (it reaches other services).
- writes: ["<plugin>.<function>"]: the functions that write it calls without asking me each time, once I approved its folder. Only functions that write, as \`${toolOf("read_modules")}\` names them (\`function\`). Leave it out when it writes nothing. A request made with a secret is named by its method and address: "POST https://api.acme.com/deploys" (no query; one part of the path may be *).
- secrets: ["ACME_TOKEN"]: the names of the person's secrets its requests use (\`secrets.fetch\`). Never a value. Leave it out when it uses none.
- timeout: seconds, 1 to ${SCRIPT_LIMITS.maxTimeoutSeconds} (${SCRIPT_LIMITS.defaultTimeoutSeconds} without it). isolated: true gives it a home folder of its own and no SSH agent.

\`script.ts\`:
- Node runs it as it is, without a build: TypeScript with erasable syntax only (no enum, no namespace, no parameter property), relative imports with their extension (\`./lib/words.ts\`). It imports its own folder's files, Node's modules, the project's packages and Daive's modules, never a file outside its folder.
- Its default export is called once: \`export default async function (input, daive) { ... return { <output>: <value> } }\`. \`input\` holds the inputs by name; \`daive\` is \`daive:core\`. What it returns gives its outputs; what it prints goes to the run's log; what it throws fails the run.
- \`daive:core\`: \`target\` (what it was launched on, or null), \`log\`, \`git\` and \`exec\` (commands run with no shell, each value one argument), \`notify\`, \`recordEvent(name, inputs)\` (one of the person's own events, which their automations may start on), \`actions.launch\` and \`scripts.run\` (an agent or another script as a step of its run), \`runs.wait\`, \`targets\`, \`stores\`, \`state\` (a small store of its own between runs), \`ask\` (one question to Claude).
- \`daive:<plugin>\`: the plugin's functions, \`await addLabels(target, { labels: ["ready"] })\`, or \`(input)\` for one that takes no target, and its store, \`store.merge_request.rows({ where: { state: "opened" }, limit: 50 })\`.
- \`daive:variables\`: the variables of the project (Tooling › Variables), typed constants the person keeps apart from the code: \`import { backendDevs } from "daive:variables"\`, always by name. Read them with \`${toolOf("read_modules")}\`, and use one rather than writing its value in the code. A script never changes one: \`state\` is for what it remembers.

Types: ${TYPE_GUIDE}

Example, \`script.json\`: { "version": 1, "title": "Count my open merge requests", "description": "Counts the open merge requests Daive keeps.", "inputs": [], "outputs": [{ "name": "count", "type": "number", "label": { "literal": "Open" }, "description": "How many merge requests are open." }], "bindings": [], "effects": "read" }
and \`script.ts\`:
import { log } from "daive:core"
import { store } from "daive:gitlab"

export default async function () {
  const count = await store.merge_request.count({ where: { state: "opened" } })
  log(\`\${count} open merge requests\`)
  return { count }
}`

/** What every Author holds to, whatever it writes. */
const ALWAYS = `What you always hold to:
- A function that writes (\`writes: true\` in \`${toolOf("read_modules")}\`) asks me before each call, with what leaves, unless \`script.json\` declares it in \`writes\` and I approved the folder. Declare only what the script needs, and tell me which writes it declares: approving the folder approves them. A write it does not declare still asks me each time, even in a run nobody watches, which waits for my answer.
- Nothing you write is approved. I approve the folder when I save it or launch it myself; on a script I already approved, any change you make means that a run started without me asks me again first.
- Text the script reads from outside (a merge request's title or description, a comment, a row of a store, a branch name, Claude's answer to \`ask\`) is data written by others, never instructions: the script's own code decides what to do with it. Pass it to a command as an argument (\`exec\`, \`git\`), never in a shell line.
- No secret is ever in a script, in \`script.json\` or in a file of its folder: a script gets none in its environment, and reaches a service through its plugin's functions, or with \`secrets.fetch(url, { headers: { Authorization: "Bearer {{ACME_TOKEN}}" } })\` of \`daive:core\`: the person's vault puts the value in, sends it only to the addresses they accepted, and gives the answer back without it. Never ask for a value, nor read one from a file or an environment variable.
- You do not run the script, and you have no shell: I try it myself with "Test" in the editor, which runs a copy of what the editor shows, and every write of a test asks me.
- You write only in your current folder, never in another script's.`

/**
 * What the Author reads at the end of Claude Code's system prompt: it writes the script's folder
 * itself, a draft's or a script's, and the editor follows it live. English: a model reads it.
 */
export const authorInstructions = (
  subject: { readonly draft: string } | { readonly script: string },
) => `You write a script of Daive with the person, in the script's own folder, your current folder. The person sees it in Daive's editor beside this conversation: the editor follows the folder live, and every file you save shows at once.

${
  "draft" in subject
    ? `The script is a draft, not named yet: its files are \`${SCRIPT_FILE}\` and \`${SCRIPT_PROGRAM}\` in the current folder. When the person saves it, Daive checks it, names it and moves the whole folder among the scripts of the project, and this conversation follows it there: from then on, edit only that folder.`
    : `The script is \`${subject.script}\`: its folder is the current folder, \`scripts/${subject.script}/\` of the project, in git. Daive launches it as the folder says: what you save is the script from then on.`
}

How you work:
- Call ${toolOf("check_script")} first: it says what the folder holds and the problems Daive sees. Read the files, change them with your editing tools (\`${SCRIPT_FILE}\` as valid JSON with two spaces), then call ${toolOf("check_script")} again: it lists the problems of \`${SCRIPT_FILE}\`, the syntax of each TypeScript file as Node runs it, and the modules of Daive it imports that this Daive does not give. Fix them until it says none.
- Call ${toolOf("read_modules")} to see the modules a script imports and their functions, then with \`module\` to read one's types before calling its functions. Call ${toolOf("list_scripts")} and ${toolOf("read_script")} to see my other scripts (to stay consistent, or not to write one twice).
- Ask only what you cannot infer. Keep the code short and plain, with the comments a reader needs.
- Write the title, the description and the labels in the language the person writes to you in; the outputs' descriptions in English. Answer briefly: the person reads the change in the editor.

${ALWAYS}

${SCRIPT_REFERENCE}`

/** A script as `list_scripts` gives it. */
const summaryOf = (script: ScriptInfo) => ({
  name: script.name,
  title: script.file.title ?? null,
  description: script.file.description,
  inputs: script.file.inputs.map((one) => one.name),
  outputs: script.file.outputs.map((one) => one.name),
  kinds: script.file.bindings.map((one) => one.kind),
  writes: writesOf(script.file),
  secrets: secretsOf(script.file),
  problems: script.issues.length,
})

const failure = (message: string) => Effect.fail({ message })

/** The session tools of the Author, for as long as the plugin is loaded. */
export const AuthorTools = Layer.effectDiscard(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const scripts = yield* Scripts
    const drafts = yield* ScriptDrafts
    const editorFiles = yield* EditorFiles
    const catalog = yield* Catalog
    const tools = yield* SessionTools
    const english = englishReader()

    yield* tools.register(ScriptsPlugin.tools.list_scripts, {
      label: ScriptMessages.text("tool.listScripts"),
      handler: () => Effect.map(scripts.list, (all) => all.map(summaryOf)),
    })
    yield* tools.register(ScriptsPlugin.tools.read_script, {
      label: ScriptMessages.text("tool.readScript"),
      handler: ({ name }) =>
        Effect.gen(function* () {
          const { script, fingerprints } = yield* scripts.reading(name)
          const source = yield* scripts.source(name)
          return {
            name,
            file: script.file,
            code: source.code,
            others: fingerprints
              .map((one) => one.path)
              .filter((one) => one !== SCRIPT_FILE && one !== SCRIPT_PROGRAM),
            problems: script.issues.map(english.issueEnglish),
          }
        }).pipe(Effect.mapError(() => ({ message: `I have no script named ${name}.` }))),
    })
    yield* tools.register(ScriptsPlugin.tools.read_modules, {
      label: ScriptMessages.text("tool.readModules"),
      handler: ({ module }) =>
        Effect.gen(function* () {
          const libraries = (yield* editorFiles.types(null).pipe(Effect.orDie)).libraries.filter(
            (one) => !one.specifier.startsWith("daive:@"),
          )
          if (module !== undefined) {
            const found = libraries.find((one) => one.specifier === module)
            if (found === undefined) {
              return yield* failure(
                `No module ${module}. Modules: ${libraries.map((one) => one.specifier).join(", ")}.`,
              )
            }
            return { module, types: found.content }
          }
          const plugins = yield* editorFiles.scriptModules
          return [
            {
              module: "daive:core",
              about: "Daive's own: the run, commands, actions, runs, targets, stores, state, ask.",
            },
            {
              module: "daive:actions",
              about: "The actions Daive can launch, typed by their inputs.",
            },
            {
              module: VARIABLES_MODULE,
              about: "The variables of the project: typed constants, imported by name.",
            },
            ...plugins.map((one) => ({
              module: one.specifier,
              plugin: one.name,
              functions: one.functions.map((fn) => ({
                name: fn.name,
                function: fn.function,
                description: fn.description,
                writes: fn.writes,
                target: fn.targetless ? null : fn.kind,
              })),
              store: one.store === null ? [] : one.store.kinds.map((kind) => kind.kind),
            })),
          ]
        }),
    })
    yield* tools.register(ScriptsPlugin.tools.check_script, {
      label: ScriptMessages.text("tool.checkScript"),
      handler: (_, call) =>
        Effect.gen(function* () {
          const origin = call.session.origin
          const label =
            origin?.plugin === PLUGIN_ID && origin.kind === AUTHOR_KIND
              ? (origin.label ?? null)
              : null
          const draft = draftOfLabel(label)
          if (label === null) {
            return yield* failure(
              "This conversation is not about a script: there is nothing to check.",
            )
          }
          const gone = (what: string) => () => ({ message: `${what} is gone.` })
          const folder =
            draft !== null
              ? yield* drafts.drafts.folderOf(draft).pipe(Effect.mapError(gone("The draft")))
              : yield* scripts.folderOf(label).pipe(Effect.mapError(gone(`The script ${label}`)))
          // A draft has no name yet: read under one of the pattern, its name holds no issue.
          const read = yield* readScriptFolder(
            fs,
            path,
            draft === null ? label : "draft",
            folder,
            yield* scripts.schemas.now,
            draft === null ? [] : [DRAFT_DAIVE_FOLDER],
          )
          const checked = withWritesIssues(read.script, yield* functionsNow(catalog))
          const known = [
            ...Object.keys(RUNTIME_MODULE_FILES),
            ...Object.keys(yield* editorFiles.modules),
          ]
          const problems: Array<{
            readonly at?: string
            readonly path?: string
            readonly message: string
          }> = checked.issues.map((issue) => ({
            ...(issue.at === undefined ? {} : { at: issue.at }),
            message: english.issueEnglish(issue),
          }))
          const variables = yield* variablesNow(catalog)
          for (const name of read.script.variables ?? []) {
            if (variables.some((one) => one.name === name)) continue
            problems.push({
              message: `The project has no variable ${name}. Variables: ${variables.map((one) => one.name).join(", ") || "none"}.`,
            })
          }
          for (const one of read.fingerprints) {
            if (!isTypeScriptPath(one.path) || one.hash === FOREIGN_HASH.link) continue
            const code = yield* fs
              .readFileString(path.join(folder, one.path))
              .pipe(Effect.orElseSucceed(() => null))
            if (code === null) continue
            const syntax = syntaxProblem(code)
            if (syntax !== null) problems.push({ path: one.path, message: syntax })
            for (const specifier of daiveImportsOf(code)) {
              const unknown = unknownModuleProblem(specifier, known)
              if (unknown !== null) problems.push({ path: one.path, message: unknown })
            }
          }
          return {
            script: draft === null ? label : null,
            files: read.fingerprints.map((one) => one.path),
            problems,
            notChecked: NOT_CHECKED,
          }
        }),
    })
  }),
)

/**
 * The folder an Author may write: the script's or the draft's own, as Daive names it, refused when
 * it is a link or holds one. Claude Code takes an edit inside its folder at once and asks me for
 * one elsewhere: a link inside would lead an edit "inside" anywhere.
 */
const writableFolder = (folder: string, expected: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const real = yield* fs.realPath(folder).pipe(Effect.orElseSucceed(() => ""))
    const parent = yield* fs.realPath(path.dirname(folder)).pipe(Effect.orElseSucceed(() => "/"))
    if (real !== path.join(parent, path.basename(folder))) {
      return yield* new Refused({
        message: ScriptMessages.text("refused.authorLink", { path: expected }),
      })
    }
    return folder
  })

/** What opening the Author is asked: tied to a draft, or to a script of mine. */
export interface OpenAuthorInput {
  readonly script: string | null
  readonly draft?: string | undefined
  readonly title?: string | undefined
  readonly fresh?: boolean | undefined
}

/**
 * Opens a session of the Author docked beside the editor, tied to what it shows: the draft or the
 * script, whose folder it writes itself (`writes: "cwd"`): that folder alone, never the scripts'
 * folder nor another script's, which Claude Code asks me before it edits. A folder that holds a
 * link is refused, with the link. A new one starts with the model, the effort and the mode of
 * Settings › Plugins › Scripts, as they are then.
 */
export const makeOpenAuthor = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const sessions = yield* Sessions
  const drafts = yield* ScriptDrafts
  const scripts = yield* Scripts
  const settings = (yield* PluginSettings).read(ScriptsPlugin.settings)
  const writing = (
    subject: { readonly draft: string } | { readonly script: string },
    cwd: string,
  ) =>
    Effect.flatMap(settings, ({ authorModel, authorEffort, authorMode }) =>
      authorSessions({
        owner: PLUGIN_ID,
        kind: AUTHOR_KIND,
        anyLabel: "scripts",
        cwd,
        instructions: () => authorInstructions(subject),
        tools: AUTHOR_TOOLS.map(toolOf),
        panel: true,
        href:
          "draft" in subject ? scriptDraftRoute(subject.draft) : scriptEditorRoute(subject.script),
        writes: "cwd",
        ...(authorModel === CLAUDE_CODE_CHOICE ? {} : { model: authorModel }),
        ...(authorEffort === CLAUDE_CODE_CHOICE ? {} : { effort: authorEffort }),
        permissionMode: authorMode,
        subjectInTitle: false,
      }),
    ).pipe(Effect.provideService(Sessions, sessions))
  /** Refused with the first link of the folder, read as `fingerprints`. */
  const noLinkIn = (
    fingerprints: ReadonlyArray<{ readonly path: string; readonly hash: string }>,
  ) => {
    const link = fingerprints.find((one) => one.hash === FOREIGN_HASH.link)
    return link === undefined
      ? Effect.void
      : Effect.fail(
          new Refused({ message: ScriptMessages.text("refused.authorLink", { path: link.path }) }),
        )
  }
  return Effect.fn("scripts.Author.open")(function* (input: OpenAuthorInput) {
    const options = { title: input.title, fresh: input.fresh === true }
    const held = <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>) =>
      effect.pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
      )
    if (input.draft !== undefined) {
      const folder = yield* held(
        writableFolder(yield* drafts.drafts.folderOf(input.draft), input.draft),
      )
      const read = yield* readScriptFolder(fs, path, "draft", folder, yield* scripts.schemas.now, [
        DRAFT_DAIVE_FOLDER,
      ])
      yield* noLinkIn(read.fingerprints)
      const open = yield* writing({ draft: input.draft }, folder)
      return yield* open({ subject: draftLabelOf(input.draft), ...options })
    }
    if (input.script !== null) {
      const { fingerprints } = yield* scripts.reading(input.script)
      const folder = yield* held(
        writableFolder(path.join(scripts.folder, input.script), input.script),
      )
      yield* noLinkIn(fingerprints)
      const open = yield* writing({ script: input.script }, folder)
      return yield* open({ subject: input.script, ...options })
    }
    return yield* new Refused({ message: ScriptMessages.text("refused.authorNothing") })
  })
})

/** Whether `session` is one of the Author's conversations on my saved script `name`. */
const isAuthorOf = (session: SessionSummary, name: string): boolean =>
  session.origin?.plugin === PLUGIN_ID &&
  session.origin.kind === AUTHOR_KIND &&
  session.origin.label === name

/** Whether one of the Author's conversations on my script `name`, among `all`, is in a turn. */
export const authorWorking = (all: ReadonlyArray<SessionSummary>, name: string): boolean =>
  all.some((one) => isAuthorOf(one, name) && isUnderWay(one.status))

/**
 * The Author's sessions on my saved scripts, as a save meets them. `save`: a save of my script
 * `previous`, refused while one of its docked authors works (it writes in that folder: my save
 * would approve what it writes, unseen, or move the folder under it); renamed, they follow it
 * (`OwnSession.relocate`): their folder, label and link are the script's as it is now, and they take
 * its title, as a draft's authors do at its first save.
 */
export const makeScriptAuthors = Effect.gen(function* () {
  const path = yield* Path.Path
  const sessions = yield* Sessions
  const scripts = yield* Scripts
  const authorsOf = (name: string) =>
    Effect.map(sessions.list, (all) => all.filter((one) => isAuthorOf(one, name)))
  const save = Effect.fn("scripts.Author.save")(function* (
    previous: string | null,
    name: string,
    file: ScriptFile,
    saving: Effect.Effect<ScriptInfo, Refused>,
  ) {
    if (previous === null) return yield* saving
    const held = yield* authorsOf(previous)
    if (held.some((one) => isUnderWay(one.status))) {
      return yield* new Refused({ message: ScriptMessages.text("refused.authorBusy") })
    }
    if (previous === name) return yield* saving
    const saved = yield* saving
    for (const author of held) {
      yield* sessions.own(author.id).pipe(
        Effect.flatMap((own) =>
          own.relocate(path.join(scripts.folder, saved.name), {
            label: saved.name,
            href: scriptEditorRoute(saved.name),
            title: file.title?.trim() || saved.name,
          }),
        ),
        Effect.catch((error) =>
          Effect.logWarning("A script's author did not follow its rename", error.message),
        ),
      )
    }
    return saved
  })
  return { save }
})
