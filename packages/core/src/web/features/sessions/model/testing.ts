/** Conversations and sessions for the tests of the model. */
import {
  type ContextUsage,
  ME_GRANT,
  PermissionRequest,
  type ReceiptSummary,
  Session,
  SessionEntry,
  type SessionEvent,
  type SessionSleep,
  type SessionStatus,
  type TurnPause,
} from "@daive/sdk/contracts"

/** The entries of a conversation, numbered from 1. */
export const entries = (...events: ReadonlyArray<SessionEvent>) =>
  events.map((event, index) => new SessionEntry({ seq: index + 1, at: 0, event }))

export const request = (
  id: string,
  tool = "Bash",
  input: unknown = { command: "npm test" },
  more: Partial<{ grants: ReadonlyArray<string>; parkedAt: number; parksAt: number }> = {},
) =>
  new PermissionRequest({
    id,
    tool,
    input,
    title: null,
    reason: null,
    preview: null,
    ...more,
  })

export const session = (
  id: string,
  title: string,
  status: SessionStatus,
  more: Partial<{
    live: boolean
    pending: ReadonlyArray<PermissionRequest>
    workspace: string
    updatedAt: number
    started: boolean
    stoppedAt: number
    context: ContextUsage
    pause: TurnPause | null
    receipt: ReceiptSummary
    sleep: SessionSleep | null
  }> = {},
) =>
  new Session({
    id,
    title,
    cwd: "/work/api",
    status,
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run: null,
    workspace: more.workspace ?? null,
    worktree: null,
    result: null,
    readOutside: false,
    grant: ME_GRANT,
    createdAt: 0,
    updatedAt: more.updatedAt ?? 0,
    started: more.started ?? true,
    live: more.live ?? false,
    pending: more.pending ?? [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: more.context ?? null,
    receipt: more.receipt ?? null,
    ...(more.stoppedAt === undefined ? {} : { stoppedAt: more.stoppedAt }),
    ...(more.pause === undefined ? {} : { pause: more.pause }),
    ...(more.sleep === undefined ? {} : { sleep: more.sleep }),
  })

/** Claude's sleep, asleep until a ticket is closed or `deadline`. */
export const sleep = (more: Partial<SessionSleep> = {}): SessionSleep => ({
  id: "s-1",
  until: {
    name: "acme.ticket.closed",
    entity: { kind: "acme.ticket", id: "4211" },
    where: "",
  },
  about: "team/api!42",
  deadline: 2_000_000,
  from: { at: 0, id: "" },
  state: "asleep",
  since: 1_000_000,
  held: null,
  lost: false,
  wake: null,
  ...more,
})
