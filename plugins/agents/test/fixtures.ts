import { type LabelledRef, literal, ME_GRANT, PluginManifest, type Run } from "@daive/sdk/contracts"

/** A run of the agent `name`, `running`, on `targets` by role, in the workspace `api`. */
export const runOf = (
  name: string,
  targets: Readonly<Record<string, ReadonlyArray<LabelledRef>>> = {},
  sessions: ReadonlyArray<string> = [],
): Run => ({
  id: "run-1",
  subject: { kind: "agent", name },
  digest: "digest",
  label: literal(name),
  targets,
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/w/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  base: null,
  changed: null,
  sessions,
  status: "running",
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: null,
  produced: [],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  checked: null,
  now: null,
  createdAt: 0,
  startedAt: 0,
  endedAt: null,
  updatedAt: 0,
  grant: ME_GRANT,
  request: {
    subject: { kind: "agent", name },
    targets: {},
    inputs: {},
    workspace: null,
    seen: "",
  },
  inputs: [],
  outputs: {},
  outputForm: null,
  declared: null,
  fromParent: null,
  page: null,
  checks: null,
})

export const MR_42: LabelledRef = { kind: "gitlab.merge_request", id: "1:42", label: "team/api!42" }

/** What a plugin knows of itself in these tests: its data and authored folders under `root`. */
export const pluginContextAt = (root: string) => ({
  manifest: new PluginManifest({
    id: "agents",
    name: "Agents",
    description: "",
    category: "claude",
  }),
  directory: root,
  dataDirectory: `${root}/data`,
  authoredDirectory: `${root}/project/agents`,
  mode: "test" as const,
})
