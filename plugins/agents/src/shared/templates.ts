import {
  type Binding,
  type InputSpec,
  literal,
  type Text,
  WORKSPACE_KIND,
  WORKTREE_KIND,
} from "@daive/sdk/contracts"
import { AgentMessages } from "../messages.ts"
import { type AgentDocument, DEFAULT_AUTONOMY, DOCUMENT_VERSION } from "./document.ts"

/**
 * The kind of target of a GitLab merge request. Named as text, never imported: the agents plugin
 * does not depend on the GitLab plugin, and a template whose kind the project lacks is hidden
 * (`availableTemplates`).
 */
export const MERGE_REQUEST = "gitlab.merge_request"
/** The operation of the GitLab plugin that reads a merge request: its description, pipeline, threads. */
export const READ_MERGE_REQUEST = "gitlab.read_merge_request"
/**
 * The operation of the GitLab plugin that posts a review on a merge request. A write: every call
 * shows the person each comment and waits for a yes.
 */
export const POST_REVIEW = "gitlab.post_review"
/** The event of the GitLab plugin that tells a merge request now conflicts with its target branch. */
const HAS_CONFLICTS = "gitlab.merge_request.conflicts"
/** The agent a template offers when its session hears a conflict: the template `rebase`, by its name. */
const REBASE_AGENT = "rebase"

/**
 * A ready-made agent the person copies and makes their own. Its words are `Text`s of this plugin's
 * catalog, rendered when it is copied (`documentOfTemplate`); its instructions are English, as
 * everything a model reads.
 */
export interface AgentTemplate {
  /** Also the name of the agent made from it. */
  readonly id: string
  readonly label: Text
  readonly description: Text
  /** The kinds of target it plugs onto: it is offered only when the project has every one. */
  readonly kinds: ReadonlyArray<string>
  readonly document: Omit<AgentDocument, "version" | "name" | "label" | "description" | "template">
}

const input = (
  name: string,
  type: InputSpec["type"],
  label: Parameters<typeof AgentMessages.text>[0],
  more: Partial<Omit<InputSpec, "name" | "type" | "label">> = {},
): InputSpec => ({ name, type, label: AgentMessages.text(label), ...more })

const mergeRequest = input("mr", { target: MERGE_REQUEST }, "template.input.mr")

const onMergeRequest = (
  inputs: NonNullable<Binding["inputs"]>,
  recommendAt: ReadonlyArray<string>,
): Binding => ({
  kind: MERGE_REQUEST,
  role: "mr",
  inputs: { mr: { from: "target" }, ...inputs },
  recommendAt,
})

/** The templates, in the order of the gallery. */
export const TEMPLATES: ReadonlyArray<AgentTemplate> = [
  {
    id: "review",
    label: AgentMessages.text("template.review.label"),
    description: AgentMessages.text("template.review.description"),
    kinds: [MERGE_REQUEST],
    document: {
      instructions: [
        "Review the merge request {{ mr }}. Read it first with the tool that reads a merge request: its description, pipeline and unresolved threads.",
        "",
        "Its author describes it as follows:",
        "{{ description }}",
        "",
        "Read the changes on this branch against its target branch. Look for bugs, missing tests, security problems and anything that would surprise a maintainer. Do not change any file.",
        "Then write a short review: what is good, what must change, what could be better, each with the file and line.",
        "Finally, post it with the tool that posts a review, one comment per finding at its file and line. I see every comment before it leaves and may refuse: if I do, post nothing else and give me the review in your answer.",
      ].join("\n"),
      autonomy: DEFAULT_AUTONOMY,
      effort: "high",
      limits: { turns: 40 },
      inputs: [
        mergeRequest,
        input("description", "markdown", "template.input.description", { required: false }),
      ],
      bindings: [onMergeRequest({ description: { from: "target", field: "description" } }, [])],
      placement: { _tag: "TargetBranch" },
      effects: "external",
      tools: [READ_MERGE_REQUEST, POST_REVIEW],
    },
  },
  {
    id: "fix-ci",
    label: AgentMessages.text("template.fixCi.label"),
    description: AgentMessages.text("template.fixCi.description"),
    kinds: [MERGE_REQUEST],
    document: {
      instructions: [
        "The pipeline of {{ mr }} failed on branch {{ branch }}.",
        "Failed jobs:",
        "{{ failed_jobs }}",
        "",
        "Find the cause, fix it, run the tests, then commit and push on this branch. If the failure does not come from this branch (a flaky job, a missing secret), change nothing and say so.",
      ].join("\n"),
      autonomy: DEFAULT_AUTONOMY,
      effort: "medium",
      limits: { turns: 60 },
      inputs: [
        mergeRequest,
        input("branch", "branch", "template.input.branch"),
        input("failed_jobs", "markdown", "template.input.failedJobs"),
      ],
      bindings: [
        onMergeRequest(
          {
            branch: { from: "target", field: "source_branch" },
            failed_jobs: { from: "target", field: "failed_jobs" },
          },
          ["pipelineFailed"],
        ),
      ],
      placement: { _tag: "TargetBranch" },
      effects: "external",
      tools: [READ_MERGE_REQUEST],
      // While its session is active, a conflict on its merge request reaches Claude, who may offer
      // the agent `rebase`: with no agent of that name, the subscription is cut alone and the
      // agent starts as it would without it (`subscriptionProblems`).
      subscriptions: [
        {
          on: HAS_CONFLICTS,
          say: "{{ target }} now conflicts with its target branch. Finish what you are doing, then offer to rebase it before you push again.",
          offer: REBASE_AGENT,
        },
      ],
    },
  },
  {
    id: "address-threads",
    label: AgentMessages.text("template.threads.label"),
    description: AgentMessages.text("template.threads.description"),
    kinds: [MERGE_REQUEST],
    document: {
      instructions: [
        "Address the unresolved threads I picked on {{ mr }}:",
        "{{ threads }}",
        "",
        "For each thread, change the code when the reviewer is right, then commit and push on this branch. When you disagree, draft a reply that explains why and give it to me in your answer: post nothing on the merge request.",
      ].join("\n"),
      autonomy: DEFAULT_AUTONOMY,
      effort: "medium",
      limits: { turns: 60 },
      inputs: [mergeRequest, input("threads", { list: "markdown" }, "template.input.threads")],
      bindings: [
        onMergeRequest({ threads: { from: "target", field: "unresolved_threads", pick: true } }, [
          "threads",
        ]),
      ],
      placement: { _tag: "TargetBranch" },
      effects: "external",
      tools: [READ_MERGE_REQUEST],
    },
  },
  {
    id: "implement",
    label: AgentMessages.text("template.implement.label"),
    description: AgentMessages.text("template.implement.description"),
    kinds: [WORKSPACE_KIND],
    document: {
      instructions: [
        "Implement the following in this repository, on the branch {{ name }}:",
        "{{ description }}",
        "",
        "Plan the change first, keep it small, follow the conventions of the code around it and add tests. Run the tests, then commit. Do not push.",
      ].join("\n"),
      autonomy: DEFAULT_AUTONOMY,
      effort: "high",
      limits: { turns: 100 },
      inputs: [
        input("name", "string", "template.input.name", {
          help: AgentMessages.text("template.input.name.help"),
        }),
        input("description", "markdown", "template.input.what", { multiline: true }),
      ],
      bindings: [{ kind: WORKSPACE_KIND }],
      placement: { _tag: "Isolated", name: "name" },
      effects: "local",
    },
  },
  {
    id: "rebase",
    label: AgentMessages.text("template.rebase.label"),
    description: AgentMessages.text("template.rebase.description"),
    kinds: [MERGE_REQUEST, WORKTREE_KIND],
    document: {
      instructions: [
        "Rebase the branch {{ branch }} onto {{ onto }}.",
        "Fetch first. Resolve each conflict by keeping the intent of both sides, run the tests after the rebase, then push with --force-with-lease. If a conflict is not clear, stop and ask me.",
      ].join("\n"),
      autonomy: DEFAULT_AUTONOMY,
      effort: "medium",
      limits: { turns: 40 },
      inputs: [
        input("branch", "branch", "template.input.branch"),
        input("onto", "branch", "template.input.onto"),
      ],
      bindings: [
        {
          kind: MERGE_REQUEST,
          inputs: {
            branch: { from: "target", field: "source_branch" },
            onto: { from: "target", field: "target_branch" },
          },
          recommendAt: ["conflicts"],
          placement: { _tag: "TargetBranch" },
        },
        {
          kind: WORKTREE_KIND,
          inputs: {
            branch: { from: "target", field: "branch" },
            onto: { from: "workspace", field: "default_branch" },
          },
        },
      ],
      placement: { _tag: "Here" },
      effects: "external",
    },
  },
]

/** The template `id`, if there is one. */
export const templateOf = (id: string): AgentTemplate | undefined =>
  TEMPLATES.find((one) => one.id === id)

/**
 * The templates the project can use: those whose every kind of target is among `kinds` (the
 * catalog's). A template that names a kind of a plugin the project does not list is hidden rather
 * than copied into an agent that would start with a problem.
 */
export const availableTemplates = (kinds: ReadonlyArray<string>): ReadonlyArray<AgentTemplate> => {
  const known = new Set(kinds)
  return TEMPLATES.filter((template) => template.kinds.every((kind) => known.has(kind)))
}

/**
 * The agent a template gives, its words rendered by `render`: from then on, the agent is the
 * person's own, and its words are what they read when they copied it.
 */
export const documentOfTemplate = (
  template: AgentTemplate,
  render: (text: Text) => string,
): AgentDocument => ({
  version: DOCUMENT_VERSION,
  name: template.id,
  label: render(template.label),
  description: render(template.description),
  template: template.id,
  ...template.document,
  inputs: template.document.inputs.map((one) => ({
    ...one,
    label: literal(render(one.label)),
    ...(one.help === undefined ? {} : { help: literal(render(one.help)) }),
  })),
})
