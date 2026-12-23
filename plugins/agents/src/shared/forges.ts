import type { Text } from "@daive/sdk/contracts"
import { AgentMessages } from "../messages.ts"

/** The words of a forge the person reads on a template and its inputs. */
type ForgeWords = Readonly<
  Record<
    | "reviewLabel"
    | "reviewDescription"
    | "fixCiLabel"
    | "fixCiDescription"
    | "threadsLabel"
    | "threadsDescription"
    | "rebaseLabel"
    | "rebaseDescription"
    | "item",
    Text
  >
>

/**
 * A service that holds my repositories and whose changes are reviewed: GitLab or GitHub. A template
 * of `templates.ts` about such a change is written once, for a forge. Everything here is named as
 * text, never imported: the agents plugin depends on neither plugin, and a template whose kind the
 * project lacks is hidden (`availableTemplates`).
 */
export interface Forge {
  /** The kind of target of a change under review. */
  readonly kind: string
  /** Added to the ids of its templates. */
  readonly suffix: "" | "-pull-request"
  /** The input that holds the change, in the agent's instructions. */
  readonly input: string
  /** What a model reads: the change, and what runs on it. */
  readonly words: { readonly item: string; readonly checks: string }
  /** What the person reads. */
  readonly labels: ForgeWords
  /** The stages where a template is offered first. */
  readonly stages: {
    readonly failed: string
    readonly threads: string
    readonly conflicts: string
  }
  /** The event that tells a change now conflicts with its target branch. */
  readonly conflicts: string
  /** Its operations: `read` reads a change; `review` posts a review, a write the person confirms. */
  readonly tools: { readonly read: string; readonly review: string }
}

const text = AgentMessages.text

export const GITLAB: Forge = {
  kind: "gitlab.merge_request",
  suffix: "",
  input: "mr",
  words: { item: "merge request", checks: "pipeline" },
  labels: {
    reviewLabel: text("template.review.label"),
    reviewDescription: text("template.review.description"),
    fixCiLabel: text("template.fixCi.label"),
    fixCiDescription: text("template.fixCi.description"),
    threadsLabel: text("template.threads.label"),
    threadsDescription: text("template.threads.description"),
    rebaseLabel: text("template.rebase.label"),
    rebaseDescription: text("template.rebase.description"),
    item: text("template.input.mr"),
  },
  stages: { failed: "pipelineFailed", threads: "threads", conflicts: "conflicts" },
  conflicts: "gitlab.merge_request.conflicts",
  tools: { read: "gitlab.read_merge_request", review: "gitlab.post_review" },
}

export const GITHUB: Forge = {
  kind: "github.pull_request",
  suffix: "-pull-request",
  input: "pr",
  words: { item: "pull request", checks: "checks" },
  labels: {
    reviewLabel: text("template.reviewPr.label"),
    reviewDescription: text("template.reviewPr.description"),
    fixCiLabel: text("template.fixChecks.label"),
    fixCiDescription: text("template.fixChecks.description"),
    threadsLabel: text("template.threadsPr.label"),
    threadsDescription: text("template.threads.description"),
    rebaseLabel: text("template.rebasePr.label"),
    rebaseDescription: text("template.rebase.description"),
    item: text("template.input.pr"),
  },
  stages: {
    failed: "checksFailed",
    threads: "threads",
    conflicts: "conflicts",
  },
  conflicts: "github.pull_request.conflicts",
  tools: { read: "github.read_pull_request", review: "github.post_review" },
}

/** In the order of the gallery. */
export const FORGES: ReadonlyArray<Forge> = [GITLAB, GITHUB]
