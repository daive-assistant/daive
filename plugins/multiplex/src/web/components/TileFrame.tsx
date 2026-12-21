import { WorkMessages, workKindKey } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  ComponentsMessages,
  Elapsed,
  IconButton,
  Menu,
  type MenuEntry,
} from "@daive/sdk/ui"
import { askOf, hrefOf, markWordOf, RunTile, StateMark, sessionAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Ellipsis, X } from "lucide-react"
import { type KeyboardEvent, memo, useEffect, useRef, useState } from "react"
import { MultiplexMessages } from "../../messages.ts"
import { tileAtom } from "../data/tiles.ts"
import { askingOf, enterOf } from "../model/asks.ts"
import { faceOf } from "../model/roots.ts"
import { sessionOfNode, type WallTile } from "../model/sessionTiles.ts"
import { ChildMarks } from "./ChildMarks.tsx"
import { TileFace } from "./TileFace.tsx"
import { ALLOW_SELECTOR, type TileFocus, TileOpen } from "./TileOpen.tsx"
import type { QuietControl } from "./useQuiet.tsx"

/** What a tile asks of the wall: the same functions for every tile, for the wall's life. */
export interface TileActions {
  /**
   * Opens it by my hand; another opened by my hand closes. `focus`: its field takes the cursor, or
   * the card of what it asks me.
   */
  readonly open: (id: string, focus?: TileFocus) => void
  readonly close: (id: string) => void
  /** It has the focus of the grid. */
  readonly focus: (id: string) => void
  /** Escape in its field: the focus goes back to the tile. */
  readonly leaveField: (id: string) => void
  readonly takeOff: (id: string) => void
  /** Gives it seat `seat` (from 0); who sat there takes its own. */
  readonly swap: (id: string, seat: number) => void
  readonly stop: (id: string) => void
  /** Asks whether to close its session (`Host.CloseSessionDialog`). */
  readonly closeSession: (id: string) => void
}

export interface TileFrameProps {
  readonly id: string
  /** Its seat, from 0: it shows `seat + 1`. */
  readonly seat: number
  /** Where the grid places it, from 1; in the list, column 1 and its row. */
  readonly column: number
  readonly row: number
  /**
   * In the list: its fixed top and height, in pixels; it is drawn only while it is near the box
   * (`content-visibility: auto`). Absent on the grid.
   */
  readonly top?: number
  readonly height?: number
  /** Open by my hand or a glance. */
  readonly open: boolean
  /** A conversation by its size alone, judged at rest: it stays one while another opens. */
  readonly bySize: boolean
  /** My hand opened it: its session is read; open otherwise, it is only glanced at. */
  readonly marksRead: boolean
  /** It is 88 px high or more: what its session did is read and shown. */
  readonly glimpse: boolean
  /** A digit or Space is held on it: its footer says what the release and Enter do. */
  readonly held: boolean
  /** Where the focus goes once it is open: its field, the card of what it asks me, or nowhere. */
  readonly focus: TileFocus
  /** It holds the grid's one tab stop. */
  readonly focused: boolean
  /** The connection is lost: what it shows stays as it was. */
  readonly frozen: boolean
  /** How many seats the swap menu offers. */
  readonly seats: number
  readonly actions: TileActions
  readonly quiet: QuietControl
  /**
   * A glance over another page (`GlanceOverlay`): the tile is there to be looked at and answered,
   * with no menu and no close of its own; its release gives the page back.
   */
  readonly glance?: boolean
}

const M = MultiplexMessages

/**
 * What an open tile shows: its own conversation (its session's, or its run's), a child session's
 * (its mark pressed), or its run (`RunTile`).
 */
type View =
  | { readonly _tag: "Own" }
  | { readonly _tag: "Session"; readonly id: string }
  | { readonly _tag: "Run" }

const OWN: View = { _tag: "Own" }

/**
 * One tile of the wall at its seat: its number, its state (icon, word, time), what it does, a mark
 * per child and the child that speaks for it, and its menu; open, the conversation of its session
 * (a session's, a run's own), or its run (`RunTile`) when it has none. Open, the marks are ways
 * in, and its face does not change. It reads its own tile and session: one session that changes
 * redraws one tile.
 */
export const TileFrame = memo(function TileFrame({
  id,
  seat,
  column,
  row,
  top,
  height,
  open,
  bySize,
  marksRead,
  glimpse,
  held,
  focus,
  focused,
  frozen,
  seats,
  actions,
  quiet,
  glance = false,
}: TileFrameProps) {
  const t = useT(M)
  const close = useT(ComponentsMessages)
  const text = useText()
  const f = useFormatters()
  const live = useAtomValue(tileAtom(id))
  // A session's tile closes its session; a run's stops its run.
  const sessionId = sessionOfNode(id)
  // Gone while I look at it: it keeps its place, greyed, until the calm.
  const last = useRef<WallTile | null>(live)
  if (live !== null) last.current = live
  const tile = live ?? last.current
  const session = useAtomValue(sessionAtom(tile?.session ?? "")) ?? null
  const [view, setView] = useState<View>(OWN)
  const shown = open || bySize
  useEffect(() => {
    if (!shown) setView(OWN)
  }, [shown])
  // Its face holds while it is open.
  const kept = useRef<string | null>(null)
  const faceId = tile === null ? null : open ? faceOf(tile, kept.current) : tile.face
  kept.current = open ? faceId : null
  const number = seat + 1
  const face = tile?.children.find((child) => child.id === faceId) ?? null
  const faceSession =
    useAtomValue(sessionAtom(face === null ? "" : (sessionOfNode(face.id) ?? ""))) ?? null
  if (tile === null) return null
  // What it asks me: its session's request, else its face's; a run's own wait is read open.
  const asking = live === null ? null : askingOf(session, faceSession)
  const ask = asking === null ? null : askOf(asking.request)
  const enter = enterOf(ask)
  const runId = id.startsWith("run:") ? id.slice("run:".length) : null
  const conversation = view._tag === "Session" ? view.id : view._tag === "Run" ? null : tile.session
  const gone = live === null
  const word = gone ? M.text("ended") : markWordOf({ state: tile.state, word: tile.word })
  const name = t("seatName", { seat: number, title: text(tile.title), state: text(word) })
  const needsMe = !gone && tile.state === "needsMe"
  const readAndAnswer = () => {
    // A run that waits for me with no session's request: its run, where its wait is answered.
    if (asking === null && runId !== null) setView({ _tag: "Run" })
    actions.open(id, asking === null ? null : "request")
  }
  /** `Mod+Enter` on the tile: its card's real `Allow`, at the card's pace, for a simple request. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || ask !== "simple" || frozen) return
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
    const allow = event.currentTarget.querySelector<HTMLElement>(ALLOW_SELECTOR)
    if (allow === null) return
    event.preventDefault()
    event.stopPropagation()
    // The card reads the key itself: a key held down, or one right after an answer, answers nothing.
    allow.dispatchEvent(
      new globalThis.KeyboardEvent("keydown", {
        key: "Enter",
        code: event.code,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        repeat: event.repeat,
        bubbles: true,
        cancelable: true,
      }),
    )
  }

  const swapItems: ReadonlyArray<MenuEntry> = Array.from({ length: seats }, (_, other) => ({
    key: `seat-${other}`,
    label: String(other + 1),
    disabled: other === seat,
    onSelect: () => actions.swap(id, other),
  }))
  const menu: ReadonlyArray<MenuEntry> = [
    { key: "page", label: t("openPage"), href: hrefOf(tile.href) },
    { key: "swap", label: t("swapSeat"), items: swapItems },
    {
      key: "off",
      label: t("takeOff"),
      description: t("takeOffHelp"),
      ...(needsMe ? { disabledReason: t("takeOffRefused") } : {}),
      onSelect: () => actions.takeOff(id),
    },
    ...((tile.state === "working" || (runId !== null && tile.state === "waiting")) && !gone
      ? [{ key: "stop", label: t("stop"), onSelect: () => actions.stop(id) }]
      : []),
    ...(sessionId !== null && !gone
      ? [
          { type: "separator" as const, key: "sep" },
          {
            key: "close",
            label: t("closeSession"),
            tone: "danger" as const,
            onSelect: () => actions.closeSession(id),
          },
        ]
      : []),
  ]
  const menuButton = (
    <Menu
      align="end"
      items={menu}
      trigger={<IconButton icon={Ellipsis} label={name} size="sm" variant="ghost" />}
    />
  )

  return (
    // biome-ignore lint/a11y/useSemanticElements: a cell of the wall's CSS grid, placed by its seat.
    <div
      role="gridcell"
      aria-label={name}
      aria-colindex={column}
      aria-rowindex={row}
      aria-selected={open}
      tabIndex={focused ? 0 : -1}
      data-seat={number}
      data-tile={id}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        if (event.target === event.currentTarget) actions.focus(id)
      }}
      onClick={(event) => {
        if (marksRead || event.defaultPrevented) return
        if ((event.target as HTMLElement).closest("button, a, [role=menu]") !== null) return
        actions.open(id)
      }}
      style={
        top === undefined || height === undefined
          ? { gridColumn: column, gridRow: row, containerType: "size" }
          : {
              position: "absolute",
              insetInline: 0,
              top,
              height,
              containerType: "size",
              contentVisibility: "auto",
              containIntrinsicSize: `auto ${height}px`,
            }
      }
      className={`relative flex min-h-0 min-w-0 cursor-default flex-col overflow-hidden rounded-lg border bg-raised outline-none focus-visible:ring-2 focus-visible:ring-focus ${
        gone ? "border-subtle opacity-60" : "border-default"
      }`}
    >
      {needsMe ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-lg border-2 border-waiting motion-safe:animate-fade-in"
        />
      ) : null}
      <div className="flex h-8 shrink-0 items-center gap-2 px-2">
        <button
          type="button"
          onClick={() => (marksRead ? actions.close(id) : actions.open(id))}
          className="flex h-6 min-w-6 items-center justify-center rounded font-mono text-small font-semibold text-secondary tabular-nums hover:bg-hover"
          aria-label={name}
        >
          {number}
        </button>
        <StateMark state={gone ? "stopped" : tile.state} word={word} still size="sm" />
        <span className="min-w-0 flex-1" />
        <span className="shrink-0 text-caption text-tertiary tabular-nums">
          {tile.endedAt !== null ? (
            t("endedAt", { at: f.clock(tile.endedAt) })
          ) : tile.state === "working" ? (
            <Elapsed from={tile.startedAt} frozen={frozen} />
          ) : null}
        </span>
        {open && !glance ? (
          <IconButton
            icon={X}
            label={close("close")}
            size="sm"
            variant="ghost"
            onClick={() => actions.close(id)}
          />
        ) : null}
        {glance ? null : menuButton}
      </div>
      {shown && tile.children.length > 0 ? (
        <div className="flex shrink-0 items-center gap-2 px-3">
          {runId !== null && tile.session !== null ? (
            <Button
              size="sm"
              variant={view._tag === "Run" ? "secondary" : "ghost"}
              onClick={() => setView(view._tag === "Run" ? OWN : { _tag: "Run" })}
            >
              {text(WorkMessages.text(workKindKey("run")))}
            </Button>
          ) : null}
          <div className="min-w-0 flex-1">
            <ChildMarks
              nodes={tile.children}
              open
              onSession={(child) => setView({ _tag: "Session", id: child })}
            />
          </div>
        </div>
      ) : null}
      {shown && conversation !== null ? (
        <TileOpen
          key={conversation}
          session={conversation}
          actions={null}
          focus={focus}
          marksRead={marksRead}
          onEscape={() => actions.leaveField(id)}
        />
      ) : shown && runId !== null ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden motion-safe:animate-fade-in">
          <RunTile run={runId} fills />
        </div>
      ) : (
        <TileFace
          tile={tile}
          session={session}
          face={face}
          marks={
            tile.children.length === 0 ? null : (
              <ChildMarks nodes={tile.children} open={false} onSession={() => undefined} />
            )
          }
          glimpse={glimpse}
          quiet={quiet}
          asking={asking}
          runAsks={needsMe && runId !== null}
          frozen={frozen}
          onRead={readAndAnswer}
        />
      )}
      {held ? (
        <p className="shrink-0 border-t border-subtle px-3 py-1.5 text-caption text-secondary">
          {t("release")} ·{" "}
          {t(
            enter === "allow" ? "enterAllows" : enter === "answer" ? "enterAnswers" : "enterWrites",
          )}
        </p>
      ) : null}
    </div>
  )
})
