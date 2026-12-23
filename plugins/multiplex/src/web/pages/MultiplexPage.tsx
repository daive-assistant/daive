import { NEW_SESSION, SessionKindMessages, type Text } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button, ComponentsMessages, ErrorState, Skeleton } from "@daive/sdk/ui"
import {
  askOf,
  attentionAtom,
  CloseSessionDialog,
  connectionLostAtom,
  currentRoute,
  DaiveClient,
  heldSessionsAtom,
  navigate,
  sessionAtom,
  useHost,
  useQuery,
  useShortcut,
  useShowing,
} from "@daive/sdk/web"
import { RegistryContext, useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Eye, Plus } from "lucide-react"
import {
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { MultiplexMessages } from "../../messages.ts"
import { EmptyWall } from "../components/EmptyWall.tsx"
import { Shelf } from "../components/Shelf.tsx"
import type { TileActions } from "../components/TileFrame.tsx"
import { ALLOW_SELECTOR, type TileFocus } from "../components/TileOpen.tsx"
import { useFollow } from "../components/useFollow.tsx"
import { useHand } from "../components/useHand.tsx"
import { useHold } from "../components/useHold.tsx"
import { useQuiet } from "../components/useQuiet.tsx"
import { useTabShown } from "../components/useTabShown.tsx"
import { WallGrid } from "../components/WallGrid.tsx"
import { WallList } from "../components/WallList.tsx"
import {
  countsAtom,
  heldAtom,
  liveWorkAtom,
  requestsAtom,
  simpleAsksAtom,
  staleAtom,
  tabShownAtom,
  tilesAtom,
  wallClockAtom,
} from "../data/tiles.ts"
import {
  browserStorage,
  followAtom,
  keepWall,
  openedAtom,
  settleWall,
  wallAtom,
} from "../data/wall.ts"
import { type Asking, askingOf, keptFocusOf } from "../model/asks.ts"
import { calmAt, isStill } from "../model/calm.ts"
import { geometryOf, placeOf } from "../model/cells.ts"
import { needsOrder, nextNeeding } from "../model/follow.ts"
import { byHand, glancing, type Opened } from "../model/opened.ts"
import { restingOf } from "../model/roots.ts"
import { looked, nextChangeAt, putBack, swapped, takenOff } from "../model/seats.ts"
import { sessionOfNode, type WallTile } from "../model/sessionTiles.ts"
import { type Size, shapeOf } from "../model/shape.ts"
import { encodeWall, WALL_KEY, type Wall } from "../model/wall.ts"

const M = MultiplexMessages

/** How long the wall waits before it shows grey seats while it reads. */
const LOADING_AFTER_MS = 150

/** The longest a browser timer waits. */
const TIMER_MAX = 2 ** 31 - 1

/** Ends the turn under way of a session; it stays, for the next message. */
const interruptAtom = DaiveClient.mutation("InterruptSession")
/** Stops a run as its Stop does. */
const stopWorkAtom = DaiveClient.mutation("StopWork")

/** The seat of `id`, from 1, or `null` when it has none. */
const seatOf = (wall: Wall, id: string): number | null => {
  const at = wall.seats.indexOf(id)
  return at === -1 ? null : at + 1
}

/** The seats kept, grey, with their numbers: never an empty wall that fills up. */
const LoadingWall = ({ seats }: { readonly seats: ReadonlyArray<string | null> }) => {
  const geometry = geometryOf(seats)
  return (
    <div
      aria-busy
      className="grid min-h-0 flex-1 gap-3"
      style={{
        gridTemplateColumns: `repeat(${Math.max(1, geometry.columns.length)}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${Math.max(1, geometry.rows.length)}, minmax(0, 1fr))`,
      }}
    >
      {seats.map((id, seat) => {
        const place = id === null ? null : placeOf(seat, geometry)
        return place === null ? null : (
          <div
            key={id}
            style={{ gridColumn: place.column + 1, gridRow: place.row + 1 }}
            className="relative rounded-lg border border-subtle"
          >
            <span className="absolute top-2 left-3 font-mono text-small text-tertiary">
              {seat + 1}
            </span>
            <Skeleton className="m-3 mt-9 h-4 w-2/3" />
          </div>
        )
      })}
    </div>
  )
}

/** The size of `box`, followed while it changes; `null` until it is measured. */
const useBoxSize = (box: RefObject<HTMLElement | null>): Size | null => {
  const [size, setSize] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (element === null || typeof ResizeObserver === "undefined") return
    const measure = () => {
      const { width, height } = element.getBoundingClientRect()
      if (width > 0 && height > 0) {
        setSize((before) =>
          before !== null && before.width === width && before.height === height
            ? before
            : { width, height },
        )
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [box])
  return size
}

/** Whether something waited long enough to be shown as loading. */
const useLate = (waiting: boolean): boolean => {
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!waiting) {
      setLate(false)
      return
    }
    const timer = setTimeout(() => setLate(true), LOADING_AFTER_MS)
    return () => clearTimeout(timer)
  }, [waiting])
  return late
}

/**
 * Multiplex: every session at work on one wall that never moves by itself. Each tile keeps its
 * seat; what arrives while I use the wall waits for two seconds of calm before it changes the
 * grid; what ended leaves 10 minutes after I saw it, 4 hours if I never did, on one timer. A
 * digit held (or Space on a tile) shows its tile for a glance and gives the wall back on release;
 * typed, Enter and a click open a tile to write in; `⇧` + digit gives the focused tile that seat;
 * `x` takes it off the wall, `c` starts a new session. A seated session is glanced at: while the
 * window shows and has the focus, it makes no toast and its notifications stay unread on the desk;
 * only a tile my hand opens reads them. Too narrow (under 480 px) or too full (more than 49
 * tiles), the wall is a list of rows in the order of the seats, with the same keys. Its tab hidden
 * for 10 s, it stops reading and keeps what it showed until the first fresh list.
 */
export const MultiplexPage = () => {
  const t = useT(M)
  const text = useText()
  const f = useFormatters()
  const host = useHost()
  const tiles = useAtomValue(tilesAtom)
  const counts = useAtomValue(countsAtom)
  const lost = useAtomValue(connectionLostAtom)
  const [wall, setWall] = useAtom(wallAtom)
  const [opened, setOpened] = useAtom(openedAtom)
  const [following, setFollowing] = useAtom(followAtom)
  const attention = useAtomValue(attentionAtom)
  const [clock, setClock] = useAtom(wallClockAtom)
  const queued = useAtomValue(heldAtom)
  const stale = useAtomValue(staleAtom)
  const reading = useAtomValue(tabShownAtom)
  const simple = useAtomValue(simpleAsksAtom)
  const requests = useAtomValue(requestsAtom)
  useTabShown()
  const registry = useContext(RegistryContext)
  const retry = useCallback(() => {
    registry.refresh(heldSessionsAtom)
    registry.refresh(liveWorkAtom)
  }, [registry])
  const interrupt = useAtomSet(interruptAtom, { mode: "promiseExit" })
  const stopWork = useAtomSet(stopWorkAtom, { mode: "promiseExit" })
  const [focused, setFocused] = useState<string | null>(null)
  const [closing, setClosing] = useState<string | null>(null)
  const [held, setHeld] = useState<string | null>(null)
  const [focusIn, setFocusIn] = useState<{
    readonly id: string
    readonly focus: TileFocus
  } | null>(null)
  const [lostAt, setLostAt] = useState<number | null>(null)
  const [said, setSaid] = useState("")
  const container = useRef<HTMLDivElement | null>(null)
  const wallBox = useRef<HTMLDivElement | null>(null)
  const boxSize = useBoxSize(wallBox)
  const quiet = useQuiet()

  const list: ReadonlyArray<WallTile> | null = AsyncResult.isSuccess(tiles) ? tiles.value : null
  // No seat changes while the connection is lost, nor on what a hidden tab kept: what shows is as
  // of then, until the first fresh list.
  const fresh = list !== null && !lost && !stale

  useEffect(() => setLostAt(lost ? Date.now() : null), [lost])

  const wallRef = useRef(wall)
  wallRef.current = wall
  const listRef = useRef(list)
  listRef.current = list
  const freshRef = useRef(fresh)
  freshRef.current = fresh
  const openedRef = useRef(opened)
  openedRef.current = opened
  const focusedRef = useRef(focused)
  focusedRef.current = focused
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  /** Seats what lives now, and sets the one timer on the next change. */
  const seatNow = useCallback(
    (letIn = false) => {
      clearTimeout(timer.current)
      const now = Date.now()
      const present = listRef.current
      if (!freshRef.current || present === null) return
      const hand = handRef.current
      // My own gesture (`.`) lets in what waits at the door, as the calm would.
      const still = !letIn && isStill(hand, now)
      const open = new Set(
        [openedRef.current.hand, openedRef.current.glance].filter(
          (id): id is string => id !== null,
        ),
      )
      const seating = settleWall(browserStorage(), wallRef.current, present, { now, still, open })
      if (encodeWall(seating.wall) !== encodeWall(wallRef.current)) {
        wallRef.current = seating.wall
        setWall(seating.wall)
      }
      const due = [
        still ? calmAt(hand) : null,
        nextChangeAt(seating.wall, present, now),
        ...present.map((tile) => tile.until ?? null),
      ].filter((at): at is number => at !== null && at > now)
      if (due.length === 0) return
      timer.current = setTimeout(
        () => {
          setClock(Date.now())
          seatNow()
        },
        Math.min(TIMER_MAX, Math.min(...due) - now + 20),
      )
    },
    [setWall, setClock],
  )
  const handRef = useHand(container, seatNow)

  useEffect(() => {
    seatNow()
  }, [list, opened, fresh, seatNow])
  useEffect(() => () => clearTimeout(timer.current), [])
  // Another window changed the wall: taken at the next calm.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === WALL_KEY) seatNow()
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [seatNow])

  // What needs me, said once per request to a screen reader.
  // A request is its tile's and its own id: a second one on a tile that still needs me is said too.
  const announced = useRef(new Set<string>())
  useEffect(() => {
    if (list === null) return
    const pending = new Set(requests.values())
    for (const key of [...announced.current]) {
      if (!pending.has(key)) announced.current.delete(key)
    }
    for (const tile of list) {
      const key = requests.get(tile.id)
      const seat = seatOf(wall, tile.id)
      if (key === undefined || seat === null || announced.current.has(key)) continue
      announced.current.add(key)
      setSaid(t("seatNeedsMe", { title: text(tile.title), seat }))
    }
  }, [list, requests, wall, t, text])

  /** A change of mine: kept at once, then seated. */
  const change = useCallback(
    (next: (wall: Wall) => Wall) => {
      const changed = next(wallRef.current)
      wallRef.current = changed
      keepWall(browserStorage(), changed)
      setWall(changed)
      seatNow()
    },
    [setWall, seatNow],
  )

  const focusTile = useCallback((id: string) => {
    setFocused(id)
    const element = container.current?.querySelector<HTMLElement>(`[data-tile="${CSS.escape(id)}"]`)
    element?.focus()
  }, [])

  /** What is open, kept in its `ref` at once: a press may end before the next render. */
  const setOpen = useCallback(
    (next: Opened) => {
      openedRef.current = next
      setOpened(next)
    },
    [setOpened],
  )

  const toast = host.toast
  const actions = useMemo((): TileActions => {
    const openTile = (id: string, focus: TileFocus = null) => {
      const before = openedRef.current.hand
      const now = Date.now()
      change((current) => {
        const seen = before === null || before === id ? current : looked(current, before, now)
        return looked(seen, id, now)
      })
      setOpen(byHand(openedRef.current, id))
      setFocusIn(focus === null ? null : { id, focus })
      setFocused(id)
    }
    const closeTile = (id: string) => {
      if (openedRef.current.hand !== id) return
      change((current) => looked(current, id, Date.now()))
      setOpen(byHand(openedRef.current, null))
      setFocusIn(null)
      focusTile(id)
    }
    const putBackTile = (id: string) => change((current) => putBack(current, id))
    return {
      open: openTile,
      close: closeTile,
      focus: (id) => setFocused(id),
      leaveField: (id) => {
        setFocusIn(null)
        focusTile(id)
      },
      takeOff: (id) => {
        const tile = listRef.current?.find((one) => one.id === id)
        if (tile?.state === "needsMe") {
          toast({ title: M.text("takeOffRefused"), tone: "waiting" })
          return
        }
        if (openedRef.current.hand === id) setOpen(byHand(openedRef.current, null))
        change((current) => takenOff(current, id))
        toast({
          title: M.text("takeOffHelp"),
          action: { label: M.text("putBack"), onClick: () => putBackTile(id) },
        })
      },
      swap: (id, seat) => change((current) => swapped(current, id, seat)),
      stop: (id) => {
        const session = sessionOfNode(id)
        if (session !== null) void interrupt({ payload: { id: session } })
        else void stopWork({ payload: { id } })
      },
      closeSession: (id) => setClosing(sessionOfNode(id)),
    }
  }, [change, setOpen, focusTile, toast, interrupt, stopWork])

  const newSession = useCallback(
    () => host.launch({ targets: [], subject: NEW_SESSION, after: "stay" }),
    [host],
  )

  /** What the tile `id` asks me now, read from the sessions as they are. */
  const askingNow = (id: string): Asking | null => {
    const tile = listRef.current?.find((one) => one.id === id)
    if (tile === undefined) return null
    const read = (session: string | null) =>
      session === null ? null : (registry.get(sessionAtom(session)) ?? null)
    return askingOf(read(tile.session), read(tile.face === null ? null : sessionOfNode(tile.face)))
  }

  /**
   * What was there when the press under way started: given back after a hold. `allowed`: `Enter`
   * pressed the real `Allow` during it.
   */
  const pressed = useRef<{
    readonly focus: Element | null
    readonly hand: string | null
    readonly allowed: boolean
  }>({ focus: null, hand: null, allowed: false })
  const hold = useHold({
    start: (id) => {
      pressed.current = {
        focus: document.activeElement,
        hand: openedRef.current.hand,
        allowed: false,
      }
      handRef.current = { ...handRef.current, held: 1, movedAt: Date.now() }
      // Open at once, as a glance; my hand's tile stays as it is. A simple request has its real
      // `Allow` take the focus: `Enter` during the press presses it.
      const asking = askingNow(id)
      if (asking !== null && askOf(asking.request) === "simple" && !lost)
        setFocusIn({ id, focus: "request" })
      if (openedRef.current.hand !== id) setOpen(glancing(openedRef.current, id))
      setHeld(id)
    },
    enter: (id) => {
      const focus = document.activeElement
      const tile = focus?.closest("[data-tile]")?.getAttribute("data-tile") ?? null
      if (focus?.matches(ALLOW_SELECTOR) && tile === id && !lost) {
        pressed.current = { ...pressed.current, allowed: true }
        return true
      }
      // Anything else asked: the tile stays open, the focus on its card.
      if (askingNow(id) !== null) setFocusIn({ id, focus: "request" })
      return false
    },
    end: (id, how, enter) => {
      handRef.current = { ...handRef.current, held: 0, movedAt: Date.now() }
      setHeld(null)
      const before = pressed.current
      setOpen(glancing(openedRef.current, null))
      if (how === "back") {
        // The wall as it was, the focus included; what I looked at counts as seen.
        change((current) => looked(current, id, Date.now()))
        setFocusIn((current) => (current?.id === id ? null : current))
        const focus = before.focus
        if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true })
      } else if (before.hand === id && !enter) actions.close(id)
      else actions.open(id, keptFocusOf(enter && !before.allowed, askingNow(id) !== null))
    },
  })
  const holdRef = useRef(hold)
  holdRef.current = hold
  const toastRef = useRef(toast)
  toastRef.current = toast
  const actionsRef = useRef(actions)
  actionsRef.current = actions

  // What needs me, in the desk's order (`attentionAtom`): Follow and `.` read the same.
  const items = useMemo(
    () => (AsyncResult.isSuccess(attention) ? attention.value.items : []),
    [attention],
  )
  const itemsRef = useRef(items)
  itemsRef.current = items
  const followingRef = useRef(following)
  followingRef.current = following

  // Follow shows a tile as a glance and nothing else: it is no gesture of mine, so nothing is
  // read, and no field nor card takes the focus.
  const showFollowed = useCallback(
    (id: string | null) => {
      const before = openedRef.current
      const after = glancing(before, id)
      if (after.glance !== before.glance) setOpen(after)
      if (id !== null && before.hand !== id) {
        setFocusIn((current) => (current?.id === id ? null : current))
      }
    },
    [setOpen],
  )
  const { paused } = useFollow({
    following,
    tiles: list,
    seats: wall.seats,
    items,
    held,
    quiet,
    show: showFollowed,
  })

  /** `.`: what needs me most, as the desk orders it; again, the next. Mine, so it opens by hand. */
  const openNeedsMe = () => {
    const present = listRef.current
    if (present === null) return
    const order = needsOrder(present, itemsRef.current)
    const id = nextNeeding(order, openedRef.current.hand)
    if (id === null) {
      toast({ title: M.text("nothingNeedsMe") })
      return
    }
    // Waiting at the wall's door for calm: my gesture lets it in first.
    if (!wallRef.current.seats.includes(id)) seatNow(true)
    if (!wallRef.current.seats.includes(id)) return
    actions.open(id, askingNow(id) === null ? null : "request")
  }
  const openNeedsMeRef = useRef(openNeedsMe)
  openNeedsMeRef.current = openNeedsMe

  // The glance of another page typed (`?open=<seat>`): that seat's tile opens here, by my hand,
  // once the wall is seated; the address is then cleaned. A seat nobody holds says so.
  const openSeat = useQuery().get("open")
  const opening = useRef<string | null>(null)
  useEffect(() => {
    if (openSeat === null) {
      opening.current = null
      return
    }
    if (opening.current === openSeat || !fresh) return
    opening.current = openSeat
    const seat = Number(openSeat)
    const id = Number.isInteger(seat) ? (wallRef.current.seats[seat - 1] ?? null) : null
    const there = id !== null && (listRef.current?.some((tile) => tile.id === id) ?? false)
    if (id !== null && there) actions.open(id, askingNow(id) === null ? "composer" : "request")
    else toast({ title: M.text("noSeat", { seat: Number.isInteger(seat) ? seat : 0 }) })
    navigate(currentRoute(), { replace: true })
  })

  const group = M.text("title")
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    // The nine digits are fixed: one hook each, in the same order on every render. Read by their
    // physical key (a French keyboard's top row without Shift, the keypad too), never registered
    // again while the page lives: that would end a press under way.
    useShortcut(
      {
        id: `multiplex.seat.${n}`,
        // `⌥` + digit is the same press, as it is from every other page (`GlanceOverlay`).
        keys: [`digit${n}`, `alt+digit${n}`],
        scope: "target",
        group,
        label: M.text("glanceHere", { seat: n }),
        run: () => {
          const id = wallRef.current.seats[n - 1] ?? null
          if (id === null) toastRef.current({ title: M.text("noSeat", { seat: n }) })
          else holdRef.current.down(id, "digit")
        },
        onRelease: (press) => holdRef.current.release(press.lost),
      },
      [],
    )
    useShortcut(
      {
        id: `multiplex.swap.${n}`,
        keys: [`shift+digit${n}`],
        scope: "target",
        group,
        label: M.text("swapSeat"),
        run: () => {
          const id = focusedRef.current
          if (id !== null) actionsRef.current.swap(id, n - 1)
        },
      },
      [],
    )
  }
  useShortcut(
    {
      id: "multiplex.new",
      keys: ["c"],
      scope: "target",
      group,
      label: SessionKindMessages.text("new"),
      run: newSession,
    },
    [newSession],
  )
  useShortcut(
    {
      id: "multiplex.off",
      keys: ["x"],
      scope: "target",
      group,
      label: M.text("takeOff"),
      run: () => {
        const id = openedRef.current.hand ?? focusedRef.current
        if (id !== null) actions.takeOff(id)
      },
    },
    [actions],
  )
  useShortcut(
    {
      id: "multiplex.close",
      keys: ["escape"],
      scope: "target",
      group,
      label: ComponentsMessages.text("close"),
      run: () => {
        const id = openedRef.current.hand
        if (id !== null) actions.close(id)
        else if (followingRef.current) setFollowing(false)
      },
    },
    [actions, setFollowing],
  )
  useShortcut(
    {
      id: "multiplex.follow",
      keys: ["f"],
      scope: "target",
      group,
      label: M.text("follow"),
      run: () => setFollowing(!followingRef.current),
    },
    [setFollowing],
  )
  useShortcut(
    {
      id: "multiplex.needsMe",
      keys: ["."],
      scope: "target",
      group,
      label: M.text("needsMostHere"),
      run: () => openNeedsMeRef.current(),
    },
    [],
  )

  const present = useMemo(() => new Set((list ?? []).map((tile) => tile.id)), [list])
  // Seated, a session is shown without being read: no toast while the window has the focus.
  const seatedPaths = useMemo(() => {
    const byId = new Map((list ?? []).map((tile) => [tile.id, tile] as const))
    return wall.seats.flatMap((id) => {
      const session = id === null ? null : (byId.get(id)?.session ?? null)
      return session === null ? [] : [`/sessions/${session}`]
    })
  }, [wall.seats, list])
  useShowing(seatedPaths, { glance: true })
  const off = wall.off.filter((id) => present.has(id))
  // What gave its seat back while it waits on something else than me; read at the wall's pace.
  const resting = useMemo(
    () => (list === null ? [] : restingOf(wall, list, Math.max(clock, Date.now()))),
    [list, wall, clock],
  )
  const seatedCount = wall.seats.filter((id) => id !== null && present.has(id)).length
  const late = useLate(list === null && !AsyncResult.isFailure(tiles))

  const header: ReadonlyArray<Text> = [
    ...(counts === null || counts.working === 0
      ? []
      : [M.text("working", { count: counts.working })]),
    ...(counts === null || counts.needsMe === 0
      ? []
      : [M.text("needsMe", { count: counts.needsMe })]),
  ]

  const body = (() => {
    if (list === null) {
      if (AsyncResult.isFailure(tiles)) {
        return <ErrorState title={t("loadFailed")} onRetry={retry} />
      }
      return late ? <LoadingWall seats={wall.seats} /> : <div className="flex-1" />
    }
    if (seatedCount === 0) return <EmptyWall onNewSession={newSession} off={off.length} />
    const taken = wall.seats.filter((id) => id !== null).length
    const shape = boxSize === null ? "grid" : shapeOf(taken, geometryOf(wall.seats), boxSize)
    const onSpace = (id: string) => hold.down(id, "space")
    return shape === "list" ? (
      <WallList
        seats={wall.seats}
        opened={opened}
        held={held}
        focusIn={focusIn}
        focused={focused}
        frozen={!fresh}
        simple={simple}
        actions={actions}
        quiet={quiet}
        onFocusTile={focusTile}
        onSpace={onSpace}
      />
    ) : (
      <WallGrid
        seats={wall.seats}
        opened={opened}
        held={held}
        focusIn={focusIn}
        focused={focused}
        frozen={!fresh}
        reading={reading}
        actions={actions}
        quiet={quiet}
        onFocusTile={focusTile}
        onSpace={onSpace}
      />
    )
  })()

  return (
    <div ref={container} className="flex h-full min-h-0 flex-col gap-3 p-3">
      <header className="page-corner-0 flex shrink-0 items-center gap-3">
        <h1 className="text-title font-semibold text-primary">{t("title")}</h1>
        <p className="min-w-0 flex-1 truncate text-small text-secondary">
          {header.map((one) => text(one)).join(" · ")}
          {lostAt === null ? null : (
            <span className="ml-3 text-tertiary">{t("asOf", { at: f.clock(lostAt) })}</span>
          )}
        </p>
        <Button
          size="sm"
          variant={following ? "primary" : "secondary"}
          icon={Eye}
          shortcut="f"
          aria-pressed={following}
          title={t("followHelp")}
          onClick={() => setFollowing(!following)}
        >
          {following && paused ? t("followingPaused") : t("follow")}
        </Button>
        <Button size="sm" variant="secondary" icon={Plus} shortcut="c" onClick={newSession}>
          {t("fresh")}
        </Button>
      </header>
      <div ref={wallBox} className="flex min-h-0 flex-1 flex-col">
        {body}
      </div>
      <Shelf
        held={queued}
        resting={resting}
        off={off}
        onPutBack={(id) => change((current) => putBack(current, id))}
      />
      <div aria-live="polite" className="sr-only">
        {said}
      </div>
      {closing === null ? null : (
        <CloseSessionDialog
          session={closing}
          open
          onOpenChange={(open) => {
            if (!open) setClosing(null)
          }}
          instead={{
            label: M.text("takeOff"),
            help: M.text("takeOffHelp"),
            onChosen: () => {
              actions.takeOff(`session:${closing}`)
              setClosing(null)
            },
          }}
        />
      )}
    </div>
  )
}
