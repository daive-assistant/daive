import {
  builtinFields,
  type CatalogSnapshot,
  type FieldInfo,
  type FieldType,
  type InputSpec,
  type Launchable,
  literal,
  type OperationInfo,
  type OutputSpec,
  type TargetKindInfo,
  type Trust,
} from "@daive/sdk/contracts"

/**
 * A catalog for the shared tests: GitLab's merge requests, two agents of mine, a workflow kept and
 * one still a draft, a read and a write of GitLab's functions. Test-only: nothing outside
 * `*.test.ts` imports it.
 */

export const MR = "gitlab.merge_request"

const field = (name: string, type: FieldType, trust: Trust = "own"): FieldInfo => ({
  name,
  type,
  label: literal(name),
  description: name,
  trust,
  lazy: false,
  builtin: false,
})

const mergeRequests: TargetKindInfo = {
  kind: MR,
  plugin: "gitlab",
  label: literal("merge request"),
  plural: literal("merge requests"),
  fields: [
    ...builtinFields("team"),
    field("pipeline", { choice: ["running", "success", "failed"] }),
    field("pipeline_sha", "string"),
    field("draft", "boolean"),
    field("labels", { list: "string" }, "team"),
  ],
  stages: [],
  hasBranch: true,
  parses: true,
  events: [],
  views: [],
}

export const input = (name: string, type: FieldType, required = true): InputSpec => ({
  name,
  type,
  label: literal(name),
  ...(required ? {} : { required: false }),
})

export const output = (name: string, type: FieldType, required = true): OutputSpec => ({
  name,
  type,
  label: literal(name),
  description: name,
  ...(required ? {} : { required: false }),
})

/** A finding of a review: where, and what. */
export const FINDING: FieldType = {
  record: { file: "path", line: "number", title: "string" },
  required: ["file", "title"],
}

const launchable = (
  key: string,
  more: Partial<Launchable> & Pick<Launchable, "inputs" | "outputs">,
): Launchable => {
  const [kind = "", name = ""] = key.split(":")
  return {
    subject: { kind, name },
    digest: `${key}#1`,
    label: literal(name),
    description: literal(name),
    bindings: [{ kind: MR }],
    placement: { _tag: "Here" },
    effects: "local",
    issues: [],
    ...more,
  }
}

const fn = (id: string, more: Partial<OperationInfo>): OperationInfo => ({
  id,
  plugin: "gitlab",
  kind: MR,
  label: literal(id),
  description: id,
  inputs: [],
  outputs: [],
  effect: "read",
  confirm: false,
  trust: "own",
  ...more,
})

export const catalog: CatalogSnapshot = {
  targetKinds: [mergeRequests],
  // An agent's run opens a session a message can take up; a workflow's opens none.
  actionKinds: [
    { kind: "agent", plugin: "agents", label: literal("Agent"), continues: true },
    { kind: "workflow", plugin: "workflows", label: literal("Workflow") },
  ],
  operations: [],
  functions: [
    fn("gitlab.post_review", {
      effect: "write",
      confirm: true,
      inputs: [input("comments", { list: FINDING })],
      outputs: [output("posted", "number")],
    }),
    fn("gitlab.get_pipeline", {
      outputs: [output("status", { choice: ["running", "success", "failed"] })],
      trust: "team",
    }),
  ],
  stores: [],
  tools: [],
  launchables: [
    launchable("agent:review", {
      inputs: [],
      outputs: [
        output("findings", { list: FINDING }),
        output("report", "markdown"),
        output("summary", "string", false),
      ],
    }),
    launchable("agent:fix-findings", {
      inputs: [input("findings", { list: FINDING }), input("focus", "string", false)],
      outputs: [output("summary", "string")],
    }),
    launchable("agent:triage", {
      inputs: [input("note", "text")],
      outputs: [],
      bindings: [],
      effects: "read",
    }),
    launchable("workflow:three-reviewers", {
      inputs: [],
      outputs: [output("verdict", "string")],
      effects: "read",
      exclusive: true,
    }),
  ],
  schemas: [],
  variables: [],
  unlisted: [launchable("workflow:draft-1", { inputs: [], outputs: [] })],
}
