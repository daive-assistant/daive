import type { Session } from "@daive/sdk/contracts"
import { useText } from "@daive/sdk/i18n/react"
import { IconButton } from "@daive/sdk/ui"
import {
  type Contributed,
  PluginBoundary,
  type SessionSide,
  type SideOpen,
  useShortcut,
} from "@daive/sdk/web"
import { createContext, useContext } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import {
  baseNameOf,
  fileSidesOf,
  sideCloseKeysOf,
  sideOpenOfCall,
  sideShortcutOf,
} from "../../model/sideModel.ts"

/**
 * What a session's page lends the cards of its conversation: the sides that can show a file, and
 * how to ask one to (a card of Edit, Write or Read: "Open in VS Code"). `null` outside a
 * session's page (a tile, a plugin's panel): no card offers it there.
 */
export interface SessionSideApi {
  readonly sides: ReadonlyArray<Contributed<SessionSide>>
  /**
   * The plugin's side open now, if any: the icons of the cards stay
   * a little visible then.
   */
  readonly open: string | null
  /** Asks the side `side` to open `open`: its `onOpen` says whether the page splits for it. */
  readonly openFile: (side: string, open: SideOpen) => void
  /** Opens the side `side`, asked of nothing; `null` when it is open or the session has none. */
  readonly show: (side: string) => (() => void) | null
}

export const SessionSideContext = createContext<SessionSideApi | null>(null)

/**
 * "Open in VS Code" on the line of a call that names a file: one small icon per side that
 * takes a file, drawn by the side's own icon and words, shown on hover and focus. Nothing for a
 * call without a file, or outside a session's page.
 */
export const OpenFileInSide = ({
  tool,
  input,
  toolUse,
}: {
  readonly tool: string
  readonly input: unknown
  /** The call's id: the side is told which call edited the file. */
  readonly toolUse: string
}) => {
  const api = useContext(SessionSideContext)
  const text = useText()
  const request = sideOpenOfCall(tool, input, toolUse)
  if (api === null || request === null) return null
  const file = request.path
  const sides = fileSidesOf(api.sides)
  if (sides.length === 0) return null
  return (
    <span
      className={`flex shrink-0 items-center transition-opacity group-hover/line:opacity-100 focus-within:opacity-100 motion-reduce:transition-none ${api.open === null ? "opacity-0" : "opacity-50"}`}
    >
      {sides.map(({ value }) => (
        <IconButton
          key={value.id}
          icon={value.icon}
          size="sm"
          variant="ghost"
          data-testid={`open-file-in-${value.id}`}
          label={
            value.openFileLabel === undefined
              ? ""
              : `${text(value.openFileLabel)} · ${baseNameOf(file)}`
          }
          // A new request each click: asking twice for the same file goes there twice.
          onClick={() => api.openFile(value.id, { ...request })}
        />
      ))}
    </span>
  )
}

/** Opens the side `side` of the session, `null` when there is nothing to open. */
export const useShowSide = (side: string | undefined): (() => void) | null => {
  const api = useContext(SessionSideContext)
  return api === null || side === undefined ? null : api.show(side)
}

/**
 * Where a file named elsewhere on the page opens (a row of a receipt): the side open now when it
 * takes a file, else the first that does; `null` outside a session's page or without one.
 */
export const useFileSide = (): {
  readonly side: SessionSide
  readonly open: (open: SideOpen) => void
} | null => {
  const api = useContext(SessionSideContext)
  if (api === null) return null
  const sides = fileSidesOf(api.sides)
  const side = sides.find(({ value }) => value.id === api.open) ?? sides[0]
  if (side === undefined) return null
  // A new request each time: asking twice for the same file goes there twice.
  return { side: side.value, open: (open) => api.openFile(side.value.id, { ...open }) }
}

/**
 * One side's shortcuts, registered while the page is shown, so "?" lists them: its `shortcut` opens
 * it, and while it is open asks its `focus` before closing it; its `closeShortcut` closes it while
 * it is open.
 */
const SideShortcut = ({
  side,
  open,
  onToggle,
}: {
  readonly side: SessionSide
  readonly open: boolean
  readonly onToggle: () => void
}) => {
  useShortcut(
    {
      id: `session.side.${side.id}`,
      keys: side.shortcut ?? [],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: side.openLabel,
      run: () => {
        if (sideShortcutOf(open, side.focus, console.error) !== "focus") onToggle()
      },
    },
    [side, open, onToggle],
  )
  useShortcut(
    {
      id: `session.side.${side.id}.close`,
      keys: sideCloseKeysOf(open, side.closeShortcut),
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: side.closeLabel,
      run: () => {
        if (open) onToggle()
      },
    },
    [side, open, onToggle],
  )
  return null
}

/**
 * The controls of the sides in the session's header: one icon per side, its own icon, named by the
 * side's own words ("Open VS Code", then "Close VS Code"), pressed while it is open, its shortcut in
 * the tooltip. They also own the shortcuts, which work wherever on the page the focus is.
 */
export const SideToggles = ({
  sides,
  open,
  onToggle,
}: {
  readonly sides: ReadonlyArray<Contributed<SessionSide>>
  readonly open: string | null
  readonly onToggle: (side: string) => void
}) => {
  const text = useText()
  return (
    <>
      {sides.map(({ value }) => {
        const pressed = open === value.id
        const shortcut = value.shortcut?.[0]
        return (
          <span key={value.id} className="contents">
            <SideShortcut side={value} open={pressed} onToggle={() => onToggle(value.id)} />
            <IconButton
              size="sm"
              icon={value.icon}
              pressed={pressed}
              data-testid={`session-side-toggle-${value.id}`}
              {...(shortcut === undefined ? {} : { shortcut })}
              label={text(pressed ? value.closeLabel : value.openLabel)}
              onClick={() => onToggle(value.id)}
            />
          </span>
        )
      })}
    </>
  )
}

/**
 * The side's body in the split: the plugin's component in its own boundary, a failure of its own
 * staying in its place. It draws its whole self, bar included.
 */
export const SidePane = ({
  side,
  session,
  open,
  onClose,
}: {
  readonly side: Contributed<SessionSide>
  readonly session: Session
  readonly open: SideOpen | null
  readonly onClose: () => void
}) => {
  const text = useText()
  const { value } = side
  return (
    <aside
      aria-label={text(value.title)}
      data-testid="session-side"
      data-side={value.id}
      className="flex h-full min-w-0 flex-col border-l border-subtle bg-canvas outline-hidden"
    >
      <PluginBoundary plugin={side.plugin}>
        <value.component session={session} folder={session.cwd} open={open} onClose={onClose} />
      </PluginBoundary>
    </aside>
  )
}
