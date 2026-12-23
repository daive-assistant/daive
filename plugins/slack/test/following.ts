import {
  type AutomationsView,
  type GateRun,
  type Launchable,
  literal,
  type QueueView,
  type RuleView,
  type RunSummary,
  type Workspace,
} from "@daive/sdk/contracts"
import type { WatchView } from "../src/shared/index.ts"

/** A channel I follow, #incidents, and what the core says around it, for the pages and their models. */

export const INCIDENTS = "C0INCIDENTS"
export const NOW = Date.now()
const MINUTE = 60_000

export const AGENT = {
  subject: { kind: "agent", name: "follow-channel" },
  digest: "d1",
  label: literal("Follow a channel"),
  description: literal("Reads it."),
  inputs: [],
  outputs: [{ name: "summary", type: "markdown", label: literal("Summary") }],
  bindings: [{ kind: "slack.channel", inputs: {} }],
  placement: { _tag: "Here" },
  effects: "local",
  issues: [],
  editor: "/p/agents/a/follow-channel",
} as unknown as Launchable

export const folderOf = (id: string, more: Partial<Workspace> = {}): Workspace =>
  ({ id, name: id, path: `/code/${id}`, available: true, remote: null, ...more }) as Workspace

export const REPLY: WatchView["replies"][number] = {
  id: "r1",
  thread: `${INCIDENTS}:1766484000.000100`,
  body: "The rollback is out, the errors go down.",
  why: "Ana asks whether the export works again.",
  at: NOW - 2 * MINUTE,
  state: "proposed",
  moved: false,
}

export const watching = (more: Partial<WatchView> = {}): WatchView => ({
  channel: INCIDENTS,
  agent: "follow-channel",
  workspace: "api",
  quietMs: 60_000,
  atMostMs: 300_000,
  perDay: 40,
  name: "incidents",
  paused: false,
  brief: null,
  unread: 0,
  replies: [],
  ...more,
})

export const ruleOf = (more: Partial<RuleView> = {}): RuleView => ({
  id: INCIDENTS,
  owner: "slack",
  name: "#incidents",
  enabled: true,
  on: ["slack.channel.message"],
  where: { channel: INCIDENTS, mine: false },
  subject: AGENT.subject,
  inputs: {},
  workspace: "api",
  gather: { quietMs: 60_000, atMostMs: 300_000 },
  perDay: 40,
  since: 1,
  createdAt: 1,
  updatedAt: 1,
  allowed: { at: 1, saw: null },
  standing: "alone",
  sight: {
    subject: AGENT.subject,
    digest: "d1",
    inputs: {},
    on: ["slack.channel.message"],
    where: { channel: INCIDENTS, mine: false },
    whereOn: {},
    workspace: "api",
    gather: { quietMs: 60_000, atMostMs: 300_000 },
    perDay: 40,
  },
  ...more,
})

export const runOf = (
  id: string,
  status: RunSummary["status"],
  more: Partial<RunSummary> = {},
): RunSummary =>
  ({
    id,
    status,
    subject: AGENT.subject,
    label: AGENT.label,
    targets: {},
    launchedBy: { _tag: "Rule", rule: `slack/${INCIDENTS}` },
    parent: null,
    waits: [],
    waitingForMe: false,
    paused: false,
    hold: null,
    createdAt: NOW - MINUTE,
    startedAt: null,
    endedAt: null,
    updatedAt: NOW,
    ...more,
  }) as unknown as RunSummary

/** The firing that started `run` for `gathered` messages. */
export const firingOf = (run: string, gathered: number) =>
  ({
    id: `slack/${INCIDENTS}@${run}`,
    owner: "slack",
    rule: INCIDENTS,
    status: "launched",
    run,
    gathered,
  }) as never

/** The firing the core refused to launch at `at`: the folder is gone. */
export const skippedOf = (at: number): AutomationsView["firings"][number] => ({
  id: `slack/${INCIDENTS}@skipped`,
  owner: "slack",
  rule: INCIDENTS,
  ruleName: "#incidents",
  event: { id: "e1", name: "slack.channel.message", at },
  target: null,
  root: null,
  depth: 1,
  subject: AGENT.subject,
  mode: "alone",
  status: "skipped",
  run: null,
  note: literal("The folder of this channel is gone."),
  gathered: 3,
  at,
  settledAt: at,
})

/** The queue, where the run `run` waits as `hold` and `limits` say. */
export const queueOf = (
  run: string,
  limits: Partial<QueueView["state"]["limits"]> = {},
  hold: Partial<NonNullable<GateRun["hold"]>> = {},
): QueueView => ({
  state: {
    runs: [
      {
        id: run,
        parent: null,
        kind: "agent",
        subject: "agent:follow-channel",
        status: "queued",
        createdAt: NOW - MINUTE,
        startedAt: null,
        updatedAt: NOW,
        alone: true,
        claims: { folder: null, target: null, claude: true },
        hold: {
          since: NOW - MINUTE,
          rank: 0,
          notBefore: null,
          approval: false,
          tries: 0,
          note: null,
          changes: [],
          ...hold,
        },
      },
    ],
    kinds: ["agent"],
    limits: {
      atOnce: 4,
      aloneAtOnce: 2,
      paused: false,
      alonePaused: false,
      quotaUntil: null,
      quotaYield: null,
      ...limits,
    },
  },
  typicalMs: {},
  ready: true,
})
