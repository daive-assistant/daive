import type {
  Effort,
  PermissionMode,
  Preferences,
  Session,
  SessionOptions,
  Workspace,
} from "@daive/sdk/contracts"
import { DEFAULT_MODEL, modelChoiceOf, takesEffort } from "./sessionsModel.ts"

/** What the new session dialog asks: its name, its options and maybe its first message. */
export interface SessionLaunch {
  /** Empty: the session takes the name of its folder. */
  readonly title: string
  readonly permissionMode: PermissionMode
  /** A model of `MODELS`, or `DEFAULT_MODEL` for Claude Code's own. */
  readonly model: string
  /** `null`: Claude Code's own. */
  readonly effort: Effort | null
  /** Empty: the session waits for my first message on its page. */
  readonly message: string
}

/** The dialog's first values: the defaults of my settings, Claude Code's own before they are read. */
export const launchOf = (defaults: Preferences["sessions"] | null): SessionLaunch => {
  const model = modelChoiceOf(defaults?.model ?? null)
  return {
    title: "",
    permissionMode: defaults?.permissionMode ?? "default",
    model,
    effort: takesEffort(model) ? (defaults?.effort ?? null) : null,
    message: "",
  }
}

/**
 * What to change on the session just made so that it runs as the dialog said: the options it was
 * not made with, `null` when it already has them all.
 */
export const launchOptionsOf = (
  launch: SessionLaunch,
  made: Pick<Session, "permissionMode" | "model" | "effort">,
): SessionOptions | null => {
  const model = launch.model === DEFAULT_MODEL ? null : launch.model
  const effort = takesEffort(launch.model) ? launch.effort : null
  const options: SessionOptions = {
    ...(launch.permissionMode === made.permissionMode
      ? {}
      : { permissionMode: launch.permissionMode }),
    ...(model === made.model ? {} : { model }),
    ...(effort === made.effort ? {} : { effort }),
  }
  return Object.keys(options).length === 0 ? null : options
}

/**
 * The workspace the dialog starts on: the one asked (the list's filter) while it is available,
 * else the only one available; none to pick from several.
 */
export const launchWorkspaceOf = (
  asked: string | null,
  workspaces: ReadonlyArray<Pick<Workspace, "id" | "available">>,
): string | null => {
  const available = workspaces.filter((one) => one.available)
  if (asked !== null && available.some((one) => one.id === asked)) return asked
  const [only, ...others] = available
  return only !== undefined && others.length === 0 ? only.id : null
}
