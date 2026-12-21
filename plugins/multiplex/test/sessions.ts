import { ME_GRANT, PermissionRequest, Session, SessionOrigin } from "@daive/sdk/contracts"

/** What a test changes of a session. */
export type SessionChange = Partial<Omit<ConstructorParameters<typeof Session>[0], "id">>

/** A session of the workspace `api` that works, made at `createdAt` 1,000; `change` what differs. */
export const sessionOf = (id: string, change: SessionChange = {}): Session =>
  new Session({
    id,
    title: id,
    cwd: "/work/api",
    status: "running",
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run: null,
    workspace: "api",
    worktree: null,
    result: null,
    readOutside: false,
    grant: ME_GRANT,
    createdAt: 1_000,
    updatedAt: 2_000,
    started: true,
    live: true,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
    ...change,
  })

/** A request to run `command`, as Claude Code asks it. */
export const askToRun = (command: string): PermissionRequest =>
  new PermissionRequest({
    id: `ask-${command}`,
    tool: "Bash",
    input: { command },
    title: null,
    reason: null,
    preview: null,
  })

/** The origin of a plugin's panel (an author). */
export const panelOrigin = new SessionOrigin({ plugin: "agents", kind: "author", panel: true })
