import {
  type CatalogSnapshot,
  draftLabelOf,
  draftOfLabel,
  type Issue,
  isUnderWay,
  Refused,
} from "@daive/sdk/contracts"
import {
  authorSessions,
  Catalog,
  PluginContext,
  Sessions,
  SessionTools,
  sessionTool,
  toolNameOf,
} from "@daive/sdk/server"
import { Effect, Layer, Option, Schema, Stream } from "effect"
import { AgentMessages } from "../../messages.ts"
import { AgentDocument, textOf } from "../../shared/document.ts"
import { agentIssues, environmentIssues } from "../../shared/issues.ts"
import type { AgentEntry } from "../../shared/rpcs.ts"
import { agentRoute, draftRoute, PLUGIN_ID } from "../domain/agent.ts"
import { AgentDrafts, AUTHOR_KIND, DRAFT_FILE } from "./AgentDrafts.ts"
import { AgentStore } from "./AgentStore.ts"

/** The full name of one of the Author's tools, as the model sees it after `mcp__daive__`. */
const toolOf = (name: string) => toolNameOf(PLUGIN_ID, name)

/** The tools of the Author that proposes: it reads my agents and proposes one; it never writes a file. */
export const AUTHOR_TOOLS = ["list_agents", "read_agent", "propose_agent"] as const

/** The tools of the Author docked beside the editor: it reads my agents and checks its file. */
export const WRITING_TOOLS = ["list_agents", "read_agent", "check_agent"] as const

/**
 * What every Author reads of the agent document, in English (a model reads it): its fields, one
 * by one, and an example. An author gets no tool of the core: what it needs of Daive is here.
 */
export const DOCUMENT_REFERENCE = `The document (version 1):
- name: the key and file name, lower case letters, digits and dashes (e.g. "fix-ci").
- label: its title in menus; description: one sentence of what it does.
- button: { label?, icon?, color? }: the button that offers it when it is recommended on a target; only when the person asks for one. label: a shorter title for it (e.g. "Rebase"); icon: a lucide icon name such as "git-branch", "git-merge", "rocket", "wrench", "bug", "eye", "reply" or "sparkles" (one Daive does not draw shows a play icon); color: one of "violet", "indigo", "blue", "sky", "teal", "emerald", "amber", "orange", "red", "pink", "fuchsia" or "graphite" (violet without it). Without it, the button shows the label and a play icon, in violet.
- instructions: what Claude reads first, in Markdown. {{ input }} inserts an input's value. Text written by others is quoted as untrusted when inserted.
- inputs: [{ name, type, label: { literal }, required? }]. name: lower case, digits and _. type: "string", "markdown", "number", "boolean", "branch", "url", "path", "date", or { target: "<kind>" } for a target itself. Declare every {{ name }} the instructions use.
- bindings: [{ kind, inputs?, recommendAt?, recommendIn?, recommendWhen? }]: the kinds of target it is offered on. inputs maps an input name to its source: { from: "target" } (the target itself), { from: "target", field: "<field>" } (e.g. "branch", "url", "title", "source_branch", "target_branch", "failed_jobs" for a merge request), or { from: "workspace", field: "id" | "name" | "path" | "remote" | "default_branch" }. Common kinds: "gitlab.merge_request", "workspace". recommendAt: stage ids where it is offered first (e.g. "pipelineFailed", "conflicts", "threads" for a merge request). recommendIn: view ids of the kind where it is offered first, after the stages (e.g. "mine", "toReview", or a view the person made). recommendWhen: ids of filters the person made on the kind (e.g. "f1"): it is offered first on the targets that pass one, after the stages and the views.
- placement: { _tag: "Here" } (the workspace's main folder, the default), { _tag: "Isolated", name?: "<input>" } (a worktree of its own named after an input), or { _tag: "TargetBranch" } (a worktree on the target's branch).
- autonomy: "ask" (default: Claude asks before editing or running), "auto", or "plan". A run an automation launches alone never gets more than the person's default mode, whatever the agent says.
- model: "opus", "sonnet", "haiku" or a full model id; effort: "low", "medium", "high", "xhigh", "max". Leave them out for the person's defaults.
- limits: { turns }: turns of one answer, 1 to 500.
- output: how what it gives back at the end shows; leave it out for none (the verdict only). { "form": "fields" }: the outputs, as a list of labels and values. { "form": "text" }: one Markdown text, the output named "text" (outputs: [{ "name": "text", "type": "markdown", "label": { "literal": "Text" }, "description": "<what Claude writes, in English>" }]).
- outputs: [{ name, type, label: { literal }, description, required? }]: the fields Claude declares with its verdict. description is what Claude reads to fill it, in English. type as an input's, or { list: "string" }, never "file".
- effects: "read" (changes nothing), "local" (changes files here) or "external" (pushes or publishes).
- tools: ids of the operations of target kinds its sessions may use (e.g. "gitlab.read_merge_request", "gitlab.post_review"), or of tools a plugin offers to actions ("<plugin>.<name>"); name only what exists. An operation that writes outside always asks the person first, at every call.

Example: { "version": 1, "name": "fix-ci", "label": "Fix the CI", "description": "Finds why the pipeline failed, fixes it on the branch and pushes.", "instructions": "The pipeline of {{ mr }} failed on branch {{ branch }}. Failed jobs:\\n{{ failed_jobs }}\\n\\nFind the cause, fix it, run the tests, then commit and push on this branch.", "inputs": [{ "name": "mr", "type": { "target": "gitlab.merge_request" }, "label": { "literal": "Merge request" } }, { "name": "branch", "type": "branch", "label": { "literal": "Branch" } }, { "name": "failed_jobs", "type": "markdown", "label": { "literal": "Failed jobs" } }], "bindings": [{ "kind": "gitlab.merge_request", "inputs": { "mr": { "from": "target" }, "branch": { "from": "target", "field": "source_branch" }, "failed_jobs": { "from": "target", "field": "failed_jobs" } }, "recommendAt": ["pipelineFailed"] }], "placement": { "_tag": "TargetBranch" }, "effects": "external", "limits": { "turns": 60 } }`

/**
 * What the Author that proposes reads at the end of Claude Code's system prompt. English: a model
 * reads it.
 */
export const AUTHOR_INSTRUCTIONS = `You are the Author of Daive's agents. An agent is a JSON document that Daive launches as a Claude Code session on a target (a merge request, a workspace). You help the person write or change one.

How you work:
- Call ${toolOf("list_agents")} to see the agents that exist, and ${toolOf("read_agent")} before changing one.
- When you know enough, call ${toolOf("propose_agent")} with the whole document. It saves nothing: the person sees your proposal as a card and saves it, or opens it in the editor. If it returns problems, fix the document and propose again.
- Ask only what you cannot infer. Keep the instructions short and concrete, written as the person would write them to Claude in the terminal.
- Write the label, the description, the instructions and \`why\` in the language the person writes to you in.
- You cannot write files or run commands: only propose.

${DOCUMENT_REFERENCE}`

/**
 * What the Author docked beside the editor reads: it writes the agent's file itself, the draft's
 * `agent.json` or `<name>.json` among the project's agents, and the editor follows it live.
 * English: a model reads it.
 */
export const writingInstructions = (
  subject: { readonly draft: string } | { readonly agent: string },
) => `You write an agent of Daive with the person, in the agent's own JSON file. An agent is a JSON document that Daive launches as a Claude Code session on a target (a merge request, a workspace). The person sees it in Daive's editor beside this conversation: the editor follows the file live, every save you make shows at once in its form.

${
  "draft" in subject
    ? `The agent is a draft, not named yet: its file is \`${DRAFT_FILE}\` in the current folder. When the person saves it the first time, Daive checks it, names it after its \`name\` and moves it to \`<name>.json\` in the folder of all the agents, which becomes your current folder: from then on, edit only that file there, never another agent's.`
    : `The agent is \`${subject.agent}\`: its file is \`${subject.agent}.json\` in the current folder, which holds every agent's file. When the person renames it in the editor, Daive moves it to \`<new name>.json\` and this conversation follows it: ${toolOf("check_agent")} always names the file you write (\`file\`). Edit only that file, never another agent's. What you save is the agent from then on: Daive launches it as the file says.`
}

How you work:
- Call ${toolOf("check_agent")} first: it names your file (\`file\`). Read that file, change it with your editing tools, as valid JSON with two spaces, then call ${toolOf("check_agent")} again: it lists the problems Daive sees (an input the instructions use but do not declare, a kind of target this Daive does not know). Fix them until it says none.
- Call ${toolOf("list_agents")} to see the other agents (to stay consistent, or not to make one twice), ${toolOf("read_agent")} to read one.
- Ask only what you cannot infer. Keep the instructions short and concrete, written as the person would write them to Claude in the terminal.
- Write the label, the description and the instructions in the language the person writes to you in.
- You write only that file; no shell command. Answer in the person's language, briefly: the person reads the change in the form.

${DOCUMENT_REFERENCE}`

/** Problems as a model reads them: where, and the sentence's key. */
const problemsOf = (issues: ReadonlyArray<Issue>) =>
  issues.map((issue) => ({ at: issue.at ?? null, code: issue.code }))

/** The catalog as it is now, if the core has told it yet. */
const snapshotOf = (catalog: Catalog["Service"]) =>
  Stream.runHead(catalog.changes).pipe(
    Effect.map((head): CatalogSnapshot | undefined => Option.getOrUndefined(head)),
  )

/** The session tools of the Author, for as long as the plugin is loaded. */
export const AuthorTools = Layer.effectDiscard(
  Effect.gen(function* () {
    const store = yield* AgentStore
    const drafts = yield* AgentDrafts
    const catalog = yield* Catalog
    const tools = yield* SessionTools
    yield* tools.register(
      sessionTool({
        name: "list_agents",
        description:
          "Lists the agents of Daive: for each, its name (key), label, description, the kinds of target it is offered on, and whether its file has problems.",
        parameters: Schema.Struct({}),
        handler: () =>
          store.current.pipe(
            Effect.map((entries) =>
              entries.map((entry) => ({
                name: entry.name,
                label: entry.document?.label ?? null,
                description: entry.document?.description ?? null,
                kinds: entry.document?.bindings.map((one) => one.kind) ?? [],
                problems: entry.issues.length,
              })),
            ),
          ),
      }),
    )
    yield* tools.register(
      sessionTool({
        name: "read_agent",
        description:
          "Reads the document of the agent `name` of Daive, as JSON: read it before proposing a change to it.",
        parameters: Schema.Struct({
          name: Schema.String.annotate({ description: "The agent's key, e.g. fix-ci." }),
        }),
        handler: ({ name }) =>
          Effect.gen(function* () {
            const entry = yield* store.get(name)
            if (entry === undefined) {
              return yield* Effect.fail({ message: `No agent named ${name}.` })
            }
            if (entry.document === null) {
              return yield* Effect.fail({ message: `The file of ${name} is not a valid agent.` })
            }
            return JSON.parse(textOf(entry.document)) as unknown
          }),
      }),
    )
    yield* tools.register(
      sessionTool({
        name: "check_agent",
        description:
          "Checks the agent file you write: returns its name (file: the draft's agent.json, or <name>.json of the agent you change, as it is named now, after a rename too) and the problems Daive sees in it, by field (at: the field's path), its own and what this Daive lacks for it (a kind of target, an operation). None means it is ready to be saved.",
        parameters: Schema.Struct({}),
        handler: (_, call) =>
          Effect.gen(function* () {
            const label = call.session.origin?.label ?? null
            const draft = draftOfLabel(label)
            const entry: AgentEntry | undefined =
              draft !== null
                ? yield* drafts
                    .entry(draft)
                    .pipe(Effect.mapError(() => ({ message: "The draft is gone." })))
                : label === null
                  ? undefined
                  : yield* store.get(label)
            if (entry === undefined) {
              return yield* Effect.fail({
                message: "This conversation is not about an agent file: there is nothing to check.",
              })
            }
            // Read from its label at each call: a rename moves it, and this conversation with it.
            const file = draft !== null ? DRAFT_FILE : `${entry.name}.json`
            if (entry.document === null) {
              return { file, problems: problemsOf(entry.issues), readable: false }
            }
            const snapshot = yield* snapshotOf(catalog)
            const found = [
              ...entry.issues,
              ...(snapshot === undefined ? [] : environmentIssues(entry.document, snapshot)),
            ]
            return { file, problems: problemsOf(found), readable: true }
          }),
      }),
    )
    yield* tools.register(
      sessionTool({
        name: "propose_agent",
        description:
          "Proposes an agent to the person: a new one, or a change of the agent `previous`. It saves nothing; the person sees it and saves it or opens it in the editor. Returns the problems of the document (a kind of target or an operation this Daive lacks among them), to fix and propose again; none means it is ready.",
        parameters: Schema.Struct({
          previous: Schema.NullOr(Schema.String).annotate({
            description: "The key of the agent it changes, or null for a new agent.",
          }),
          document: AgentDocument,
          why: Schema.String.annotate({
            description: "One or two sentences for the person: what it does, or what changed.",
          }),
        }),
        handler: ({ document }) =>
          Effect.gen(function* () {
            const snapshot = yield* snapshotOf(catalog)
            const found = [
              ...agentIssues(document),
              ...(snapshot === undefined ? [] : environmentIssues(document, snapshot)),
            ]
            return { problems: problemsOf(found), saved: false }
          }),
      }),
    )
  }),
)

/**
 * A save of my agent `previous` under another name: refused while one of its docked authors works
 * (it writes the file that moves), then they follow it (`OwnSession.relocate`): their label and
 * link name the agent as it is now, and they take its title, as a draft's authors do at its first
 * save. Any other save goes through as it is.
 */
export const makeFollowRename = Effect.gen(function* () {
  const sessions = yield* Sessions
  const store = yield* AgentStore
  const authorsOf = (name: string) =>
    Effect.map(sessions.list, (all) =>
      all.filter(
        (one) =>
          one.origin?.plugin === PLUGIN_ID &&
          one.origin.kind === AUTHOR_KIND &&
          one.origin.label === name,
      ),
    )
  return Effect.fn("agents.Author.followRename")(function* (
    previous: string | null,
    document: AgentDocument,
    save: Effect.Effect<AgentEntry, Refused>,
  ) {
    if (previous === null || previous === document.name) return yield* save
    const held = yield* authorsOf(previous)
    if (held.some((one) => isUnderWay(one.status))) {
      return yield* new Refused({ message: AgentMessages.text("refused.authorBusy") })
    }
    const saved = yield* save
    yield* Effect.annotateCurrentSpan("authors", held.length)
    for (const author of held) {
      yield* sessions.own(author.id).pipe(
        Effect.flatMap((own) =>
          own.relocate(store.folder, {
            label: saved.name,
            href: agentRoute(saved.name),
            title: document.label.trim() || saved.name,
          }),
        ),
        Effect.catch((error) =>
          Effect.logWarning("An agent's author did not follow its rename", error.message),
        ),
      )
    }
    return saved
  })
})

/** What opening the Author is asked: tied to a draft, to an agent, or to none. */
export interface OpenAuthorInput {
  readonly agent: string | null
  readonly draft?: string | undefined
  readonly title?: string | undefined
  readonly fresh?: boolean | undefined
}

/**
 * Opens a session of the Author. Tied to a draft or an agent (the editor's dock), it writes that
 * file itself, in its folder (`writes: "cwd"`); tied to none, it reads my agents and proposes one
 * as a card, never writing a file, from the plugin's data folder (the project's agents folder may
 * not exist yet).
 */
export const makeOpenAuthor = Effect.gen(function* () {
  const context = yield* PluginContext
  const sessions = yield* Sessions
  const drafts = yield* AgentDrafts
  const store = yield* AgentStore
  const proposing = yield* authorSessions({
    owner: PLUGIN_ID,
    kind: AUTHOR_KIND,
    anyLabel: "agents",
    cwd: context.dataDirectory,
    instructions: AUTHOR_INSTRUCTIONS,
    tools: AUTHOR_TOOLS.map(toolOf),
    panel: true,
  })
  const writing = (subject: { readonly draft: string } | { readonly agent: string }, cwd: string) =>
    authorSessions({
      owner: PLUGIN_ID,
      kind: AUTHOR_KIND,
      anyLabel: "agents",
      cwd,
      instructions: () => writingInstructions(subject),
      tools: WRITING_TOOLS.map(toolOf),
      panel: true,
      href: "draft" in subject ? draftRoute(subject.draft) : agentRoute(subject.agent),
      writes: "cwd",
      subjectInTitle: false,
    }).pipe(Effect.provideService(Sessions, sessions))
  return Effect.fn("agents.Author.open")(function* (input: OpenAuthorInput) {
    const options = { title: input.title, fresh: input.fresh === true }
    if (input.draft !== undefined) {
      const folder = yield* drafts.drafts.folderOf(input.draft)
      const open = yield* writing({ draft: input.draft }, folder)
      return yield* open({ subject: draftLabelOf(input.draft), ...options })
    }
    if (input.agent !== null) {
      const entry = yield* store.get(input.agent)
      if (entry === undefined) {
        return yield* new Refused({
          message: AgentMessages.text("refused.unknown", { name: input.agent }),
        })
      }
      const open = yield* writing({ agent: input.agent }, store.folder)
      return yield* open({ subject: input.agent, ...options })
    }
    return yield* proposing({ subject: null, ...options })
  })
})
