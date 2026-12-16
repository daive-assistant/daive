import { type ComponentType, createContext, type ReactNode, useContext, useEffect } from "react"
import type { Text } from "../contracts/index.ts"
import type { ShortcutSpec } from "./plugin.ts"

/** A toast: references and states only, never what someone wrote. */
export interface HostToast {
  readonly title: Text
  readonly body?: Text
  readonly tone?: "neutral" | "working" | "waiting" | "success" | "danger"
  /** One thing to do from the toast, "Undo" after a removal; the toast closes after it. */
  readonly action?: { readonly label: Text; readonly onClick: () => void }
}

/**
 * A conversation whose session is not made yet: its intro, its suggestions and its composer show,
 * and the first message I send makes the session, not before. A surface that offers Claude
 * (a dock, a panel) opens nothing until I write to it.
 */
export interface NewSession {
  /** Where what I type is kept until then, across pages: the surface's own key. */
  readonly key: string
  /** Makes the session: its id, or why it could not be made (the message is then given back). */
  readonly create: () => Promise<{ readonly session: string } | { readonly failure: Text }>
  /** The first message is in the session made for it: the surface shows that session now. */
  readonly onCreated: (session: string) => void
}

/** What `Host.SessionConversation` shows a session with. */
export interface SessionConversationProps {
  /** The session's id, or how to make it with the first message (`NewSession`). */
  readonly session: string | NewSession
  /** Before the first message: what the session is for. */
  readonly intro?: ReactNode
  /** Before the first message: messages sent in one click. */
  readonly suggestions?: ReadonlyArray<string>
  /** Put in the composer, the caret at its end, each time `key` changes. */
  readonly prefill?: { readonly text: string; readonly key: number }
  /** An answer of Claude ended: what it may have changed is read again. */
  readonly onTurnEnded?: () => void
  /** The session's model and effort, above the conversation. */
  readonly options?: boolean
  /** What the composer says while nothing is under way, instead of the generic words. */
  readonly placeholder?: string
}

/**
 * What `Host.SessionTile` shows a session with. Not the `sessionPanels` slot (a panel beside a
 * session's conversation on its page): a whole live session, for a surface that shows several.
 */
export interface SessionTileProps {
  /** The session's id; one Daive no longer holds shows its header and a line that says so. */
  readonly session: string
  /** The surface's own buttons, at the end of the header's first line. */
  readonly actions: ReactNode
  /** Fills its parent's height (a tile on a wall); its own height otherwise. */
  readonly fills?: boolean
  /** The composer's id, so that the surface can focus it. */
  readonly composerId?: string
}

/** Another way out of the close dialog, beside closing (a tile's "Remove the tile"). */
export interface CloseInstead {
  readonly label: Text
  /** What choosing it does, in one sentence under the choices. */
  readonly help: Text
  readonly onChosen: () => void
}

/** What `Host.CloseSessionDialog` asks about. */
export interface CloseSessionDialogProps {
  /** The session's id; once Daive no longer holds it, the dialog closes. */
  readonly session: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly instead?: CloseInstead | undefined
}

/**
 * The core UI a plugin needs and only the app can build, since it needs core data. The SDK
 * declares it; the app gives the implementations, from its features.
 */
export interface Host {
  /** A link to a session, by its name. */
  readonly SessionLink: ComponentType<{ readonly session: string }>
  /**
   * A session's conversation and composer, without the page: for a plugin's own panel. Requests
   * are answered in place.
   */
  readonly SessionConversation: ComponentType<SessionConversationProps>
  /**
   * A live session in a panel, as its page shows it in less room: a compact header (its title,
   * status, folder and mode, the model, effort and mode selects while it is tall enough), the
   * conversation with its turns bar and strips, the composer. Its keys (`[`, `]`, `mod+f`) act
   * only while the focus is inside it; every Escape it handles is `preventDefault`ed. Its root is
   * a size container.
   */
  readonly SessionTile: ComponentType<SessionTileProps>
  /**
   * "Close the session?", as the session's page asks it: keep or remove a worktree Daive made, or
   * review its changes; it runs `CloseSession` and shows its refusal. `instead` adds another way
   * out beside closing.
   */
  readonly CloseSessionDialog: ComponentType<CloseSessionDialogProps>
  readonly toast: (toast: HostToast) => void
  /** Adds a shortcut to the registry (and the `?` sheet) until the returned function is called. */
  readonly registerShortcut: (spec: ShortcutSpec) => () => void
}

export const HostContext = createContext<Host | null>(null)

/** The host the app gives. Throws outside the app (a plugin's tests give their own). */
export const useHost = (): Host => {
  const host = useContext(HostContext)
  if (host === null) throw new Error("useHost is read outside the app: no HostContext above.")
  return host
}

/** A link to a session, by its name. */
export const SessionLink: Host["SessionLink"] = (props) => {
  const { SessionLink: Component } = useHost()
  return <Component {...props} />
}

/** A session's conversation and composer, in a plugin's panel. */
export const SessionConversation: Host["SessionConversation"] = (props) => {
  const { SessionConversation: Component } = useHost()
  return <Component {...props} />
}

/** A live session in a panel of its own, its keys scoped to it (`Host.SessionTile`). */
export const SessionTile: Host["SessionTile"] = (props) => {
  const { SessionTile: Component } = useHost()
  return <Component {...props} />
}

/** The close dialog of a session (`Host.CloseSessionDialog`). */
export const CloseSessionDialog: Host["CloseSessionDialog"] = (props) => {
  const { CloseSessionDialog: Component } = useHost()
  return <Component {...props} />
}

/** Registers `spec` while the component is mounted; `deps` as for `useEffect`. */
export const useShortcut = (spec: ShortcutSpec, deps: ReadonlyArray<unknown>): void => {
  const { registerShortcut } = useHost()
  // The caller names what `spec` depends on.
  useEffect(() => registerShortcut(spec), [registerShortcut, ...deps])
}
