import type { Session } from "@daive/sdk/contracts"
import { useText } from "@daive/sdk/i18n/react"
import { Button, IconButton } from "@daive/sdk/ui"
import { type Contributed, PluginBoundary, type SessionSide, useShortcut } from "@daive/sdk/web"
import { createContext, useContext } from "react"
import { SessionsWebMessages } from "../../messages.ts"
import { baseNameOf, fileOfCall, fileSidesOf } from "../../model/sideModel.ts"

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
  readonly openFile: (side: string, file: string) => void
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
}: {
  readonly tool: string
  readonly input: unknown
}) => {
  const api = useContext(SessionSideContext)
  const text = useText()
  const file = fileOfCall(tool, input)
  if (api === null || file === null) return null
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
          onClick={() => api.openFile(value.id, file)}
        />
      ))}
    </span>
  )
}

/** One side's shortcut: registered while the page is shown, so "?" lists it. */
const SideShortcut = ({
  side,
  onToggle,
}: {
  readonly side: SessionSide
  readonly onToggle: () => void
}) => {
  useShortcut(
    {
      id: `session.side.${side.id}`,
      keys: side.shortcut ?? [],
      scope: "target",
      group: SessionsWebMessages.text("shortcutsGroup"),
      label: side.openLabel,
      run: onToggle,
    },
    [side, onToggle],
  )
  return null
}

/**
 * The controls of the sides in the session's header: one button per side, named by the side's own
 * words ("Open VS Code", then "Close VS Code"), pressed while it is open, its shortcut in the
 * tooltip. They also own the shortcuts, which work wherever on the page the focus is.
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
            <SideShortcut side={value} onToggle={() => onToggle(value.id)} />
            <Button
              size="md"
              variant={pressed ? "ghost" : "secondary"}
              icon={value.icon}
              aria-pressed={pressed}
              data-testid={`session-side-toggle-${value.id}`}
              {...(shortcut === undefined ? {} : { shortcut })}
              className={pressed ? "border border-working-line bg-selected text-accent" : ""}
              onClick={() => onToggle(value.id)}
            >
              {text(pressed ? value.closeLabel : value.openLabel)}
            </Button>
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
  file,
  onClose,
}: {
  readonly side: Contributed<SessionSide>
  readonly session: Session
  readonly file: string | null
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
        <value.component session={session} folder={session.cwd} file={file} onClose={onClose} />
      </PluginBoundary>
    </aside>
  )
}
