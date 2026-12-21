import { useT } from "@daive/sdk/i18n/react"
import { Skeleton } from "@daive/sdk/ui"
import {
  askOf,
  connectionLostAtom,
  navigate,
  paramsOf,
  pluginRoute,
  routeOf,
  searchOf,
  sessionAtom,
  useHost,
  usePath,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useRef, useState } from "react"
import { MultiplexMessages } from "../../messages.ts"
import { Multiplex } from "../../shared/plugin.ts"
import { tileAtom, tilesAtom } from "../data/tiles.ts"
import { browserStorage, readWall } from "../data/wall.ts"
import { askingOf } from "../model/asks.ts"
import { sessionOfNode } from "../model/sessionTiles.ts"
import { type TileActions, TileFrame } from "./TileFrame.tsx"
import { ALLOW_SELECTOR, type TileFocus } from "./TileOpen.tsx"
import { useHold } from "./useHold.tsx"
import type { QuietControl } from "./useQuiet.tsx"

const M = MultiplexMessages

/** The wall's page: where `⌥` + digit is the wall's own digit, and the overlay stays out. */
const WALL_ROUTE = pluginRoute(Multiplex.id)

/** The tile of a seat the overlay shows, and its seat from 1. */
interface Glanced {
  readonly id: string
  readonly seat: number
}

/** A glance looks and answers: it moves, opens and closes nothing on the wall. */
const NOTHING = (): void => undefined
const GLANCE_ACTIONS: TileActions = {
  open: NOTHING,
  close: NOTHING,
  focus: NOTHING,
  leaveField: NOTHING,
  takeOff: NOTHING,
  swap: NOTHING,
  stop: NOTHING,
  closeSession: NOTHING,
}

/** No tile at rest is shown here: nothing is followed for a quiet word. */
const NO_QUIET: QuietControl = { moved: NOTHING, forget: NOTHING, moves: () => [] }

const BOX_STYLE = {
  width: 640,
  height: 560,
  maxWidth: "100%",
  maxHeight: "100%",
  gridTemplateColumns: "minmax(0, 1fr)",
  gridTemplateRows: "minmax(0, 1fr)",
} as const

/**
 * The tile of the seat held, in the middle of the page: its conversation (or its run) read and
 * answered as on the wall, nothing of it marked read. A simple request has its real `Allow` take
 * the focus, so that `Enter` allows it; any other asks `Enter` to keep the tile, the focus on its
 * card. Reads the sessions and the work only while it shows.
 */
const GlancePanel = ({
  glanced,
  entered,
}: {
  readonly glanced: Glanced
  readonly entered: boolean
}) => {
  const t = useT(M)
  const tiles = useAtomValue(tilesAtom)
  const tile = useAtomValue(tileAtom(glanced.id))
  const lost = useAtomValue(connectionLostAtom)
  const session = useAtomValue(sessionAtom(tile?.session ?? "")) ?? null
  const face = tile?.face ?? null
  const faceSession =
    useAtomValue(sessionAtom(face === null ? "" : (sessionOfNode(face) ?? ""))) ?? null
  const asking = tile === null ? null : askingOf(session, faceSession)
  // A simple request takes the focus on its `Allow` at once; another only once `Enter` came.
  const focus: TileFocus =
    asking === null || lost
      ? null
      : askOf(asking.request) === "simple" || entered
        ? "request"
        : null
  const loading = !AsyncResult.isSuccess(tiles)
  return (
    <div className="grid" style={BOX_STYLE}>
      {tile === null ? (
        <div className="flex flex-col gap-2 rounded-lg border border-default bg-raised p-4">
          {loading ? (
            <Skeleton className="h-4 w-2/3" />
          ) : (
            <p className="text-body text-secondary">{t("noSeat", { seat: glanced.seat })}</p>
          )}
        </div>
      ) : (
        <TileFrame
          id={glanced.id}
          seat={glanced.seat - 1}
          column={1}
          row={1}
          open
          bySize={false}
          marksRead={false}
          glimpse={false}
          held
          focus={focus}
          focused={false}
          frozen={lost}
          seats={0}
          actions={GLANCE_ACTIONS}
          quiet={NO_QUIET}
          glance
        />
      )}
    </div>
  )
}

/** `⌥1` to `⌥9`, bound for as long as this renders (never on the wall's own page). */
const GlanceKeys = ({
  down,
  release,
}: {
  readonly down: (seat: number) => void
  readonly release: (lost: boolean) => void
}) => {
  const group = M.text("title")
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    // The nine are fixed: one hook each, in the same order on every render, bound once.
    useShortcut(
      {
        id: `multiplex.glance.${n}`,
        keys: [`alt+digit${n}`],
        scope: "global",
        group,
        label: M.text("glanceHere", { seat: n }),
        run: () => down(n),
        onRelease: (press) => release(press.lost),
      },
      [],
    )
  }
  return null
}

/**
 * The glance, from every page (mounted once over the app): `⌥` + a digit shows the tile of that
 * seat of the wall in the middle of the page for as long as the keys are held, and the release
 * gives back the page and the focus it had. Typed, it goes to the wall with that tile open
 * (`?open=<seat>`, read by `MultiplexPage`); `Enter` during the press allows a simple request or
 * keeps the tile as on the wall; `Escape` or losing the window gives the page back. An empty seat
 * says so. On the wall's own page the digit is the wall's, with or without `⌥`.
 */
export const GlanceOverlay = () => {
  const t = useT(M)
  const host = useHost()
  const onWall = routeOf(usePath()) === WALL_ROUTE
  const [glanced, setGlanced] = useState<Glanced | null>(null)
  const [entered, setEntered] = useState(false)
  /** What a press is on, kept at once: a press may end before the next render. */
  const pressing = useRef<Glanced | null>(null)
  /** What had the focus when the press started: given back when it ends held. */
  const before = useRef<Element | null>(null)
  const toast = useRef(host.toast)
  toast.current = host.toast

  const hold = useHold({
    start: () => {
      before.current = document.activeElement
      setEntered(false)
      setGlanced(pressing.current)
    },
    enter: (id) => {
      const focus = document.activeElement
      const tile = focus?.closest("[data-tile]")?.getAttribute("data-tile") ?? null
      // The real `Allow` of a simple request: the key presses it. Anything else keeps the tile.
      if (focus?.matches(ALLOW_SELECTOR) && tile === id) return true
      setEntered(true)
      return false
    },
    end: (_id, how) => {
      const ended = pressing.current
      pressing.current = null
      setGlanced(null)
      setEntered(false)
      if (how === "back") {
        const focus = before.current
        if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true })
      } else if (ended !== null) {
        navigate(`${WALL_ROUTE}${searchOf(paramsOf({ open: String(ended.seat) }))}`)
      }
      before.current = null
    },
  })
  const holdRef = useRef(hold)
  holdRef.current = hold

  // Escape gives the page back, whatever has the focus in the tile.
  useEffect(() => {
    if (glanced === null) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      holdRef.current.release(true)
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [glanced])

  const down = (seat: number) => {
    if (pressing.current !== null) return
    // The wall as this browser keeps it: the seats are shared by its tabs.
    const id = readWall(browserStorage(), Date.now()).seats[seat - 1] ?? null
    if (id === null) {
      toast.current({ title: M.text("noSeat", { seat }) })
      return
    }
    pressing.current = { id, seat }
    holdRef.current.down(id, "digit")
  }
  const release = (lost: boolean) => holdRef.current.release(lost)

  return (
    <>
      {onWall ? null : <GlanceKeys down={down} release={release} />}
      {glanced === null ? null : (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={t("glanceHere", { seat: glanced.seat })}
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 motion-safe:animate-fade-in"
        >
          <GlancePanel glanced={glanced} entered={entered} />
        </div>
      )}
    </>
  )
}
