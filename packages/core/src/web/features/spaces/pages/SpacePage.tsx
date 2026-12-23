import type { SpaceSummary, SpaceView } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  Menu,
  PageNotFound,
  Popover,
  Skeleton,
  SplitPane,
  serverNow,
  toast,
  useDocumentTitle,
  useMediaQuery,
} from "@daive/sdk/ui"
import { failureTextOf, hrefOf, loadableOf } from "@daive/sdk/web"
import { useAtom, useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Archive, Folder, MessageSquarePlus, PanelLeft, Radio } from "lucide-react"
import { type MouseEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from "react"
import { newSession, showLaunchesHere } from "../../catalog/index.ts"
import { thingLookupAtom } from "../../desk/index.ts"
import { Board } from "../components/Board.tsx"
import { BuddyPane } from "../components/BuddyPane.tsx"
import { AwayStrip, LivePanel } from "../components/LivePanel.tsx"
import { ClosePane } from "../components/Pane.tsx"
import { Rail } from "../components/Rail.tsx"
import { RunPane } from "../components/RunPane.tsx"
import { SpaceMenu } from "../components/SpaceMenu.tsx"
import { useWorkspaceNames } from "../components/SpacePreviewPanel.tsx"
import { TargetPane } from "../components/TargetPane.tsx"
import { useFocusKey, useNextWaiting } from "../components/useSpaceStage.ts"
import {
  keepLeft,
  keepLiveShown,
  keepSpaceRunAtom,
  leftAt,
  liveShownAtom,
  parkSpaceAtom,
  spacesAtom,
  spaceViewAtom,
  stageAtom,
} from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { FOCUS } from "../model/mode.ts"
import {
  BOARD,
  BUDDY,
  closeSide,
  openFrom,
  type Place,
  placeKey,
  placeOfRoute,
  type Side,
  showPlace,
  togglePlace,
} from "../model/places.ts"
import { whileAway } from "../model/seen.ts"

/** The rail beside the stage; below, behind a button. */
const RAIL = "(min-width: 900px)"
/** Two panes; below, the one used last. */
const TWO = "(min-width: 1180px)"
/** What happens live shows by itself. */
const ROOMY = "(min-width: 1680px)"

/** When I left the space last, read as I come back: from another page, or from another window. */
const useLeftAt = (id: string) => {
  const [visit, setVisit] = useState(() => ({ left: leftAt(id), back: serverNow() }))
  useEffect(() => {
    const leave = () => keepLeft(id, serverNow())
    const onVisibility = () => {
      if (document.visibilityState === "hidden") leave()
      else setVisit({ left: leftAt(id), back: serverNow() })
    }
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pagehide", leave)
    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", leave)
      leave()
    }
  }, [id])
  return visit
}

const Space = ({ summary, view }: { readonly summary: SpaceSummary; readonly view: SpaceView }) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const { space } = summary
  useDocumentTitle(space.name)
  const [stage, setStage] = useAtom(stageAtom(space.id))
  const [liveKept, setLiveKept] = useAtom(liveShownAtom)
  const keepRun = useAtomSet(keepSpaceRunAtom, { mode: "promiseExit" })
  const railed = useMediaQuery(RAIL)
  const two = useMediaQuery(TWO)
  const roomy = useMediaQuery(ROOMY)
  const [railOpen, setRailOpen] = useState(false)
  const visit = useLeftAt(space.id)
  const [dismissed, setDismissed] = useState<number | null>(null)
  const missed = useMemo(() => whileAway(view.news, visit.left, visit.back), [view.news, visit])
  const live = liveKept ?? roomy

  const setLive = useCallback(
    (shown: boolean) => {
      setLiveKept(shown)
      keepLiveShown(shown)
    },
    [setLiveKept],
  )
  const show = useCallback(
    (place: Place) => {
      setRailOpen(false)
      setStage((before) => showPlace(before, place))
    },
    [setStage],
  )
  const openLast = useCallback(
    (place: Place) => setStage((before) => openFrom(before, before.last, place)),
    [setStage],
  )

  // Whatever button launches from here, the run is the space's and shows in it.
  useEffect(
    () =>
      showLaunchesHere((run) => {
        setStage((before) => openFrom(before, before.last, { _tag: "Run", id: run }))
        void keepRun({ payload: { id: space.id, run } }).then((exit) => {
          const failure = failureTextOf(exit)
          if (failure !== null) toast({ tone: "danger", title: text(failure) })
        })
      }),
    [space.id, keepRun, setStage, text],
  )

  // A space may touch several workspaces: I say which one, when there is a choice.
  const places = useWorkspaceNames(view.workspaces)
  const [choosing, setChoosing] = useState(false)
  const [only] = places
  const direct = places.length > 1 ? null : (only?.id ?? undefined)
  const start = useCallback(
    () => (direct === null ? setChoosing(true) : newSession(direct)),
    [direct],
  )
  const toggleBuddy = useCallback(() => setStage((one) => togglePlace(one, BUDDY)), [setStage])
  const showBoard = useCallback(() => show(BOARD), [show])
  const toggleLive = useCallback(() => setLive(!live), [setLive, live])
  useFocusKey("next", ["."], SpacesWebMessages.text("keys.next"), useNextWaiting(space.id))
  useFocusKey("buddy", ["b"], SpacesWebMessages.text("keys.buddy"), toggleBuddy)
  useFocusKey("board", ["a"], SpacesWebMessages.text("keys.board"), showBoard)
  useFocusKey("live", ["l"], SpacesWebMessages.text("keys.live"), toggleLive)
  useFocusKey("session", ["c"], SpacesWebMessages.text("keys.session"), start)

  const lookup = useAtomValue(thingLookupAtom)
  /** A link to something of this space opens it here; one that says it leaves, leaves. */
  const follow = (side: Side) => (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey) return
    const link = (event.target as Element).closest<HTMLAnchorElement>("a[href^='#']")
    if (link === null || link.closest("[data-leaves]") !== null) return
    const place = placeOfRoute(link.getAttribute("href")?.slice(1) ?? "", {
      buddy: space.buddy,
      runs: view.runs.map((run) => run.id),
      targets: view.targets,
      lookup,
    })
    if (place === null) return
    event.preventDefault()
    setStage((before) => openFrom(before, side, place))
  }

  const pane = (place: Place, side: Side) => {
    const close = () => setStage((before) => closeSide(before, side))
    const open = (to: Place) => setStage((before) => openFrom(before, side, to))
    const body = (): ReactNode => {
      switch (place._tag) {
        case "Board":
          return (
            <Board
              space={space}
              view={view}
              onOpen={open}
              actions={
                // The list is what is left when nothing else shows: nothing to close then.
                stage.beside === null ? null : <ClosePane onClose={close} />
              }
            />
          )
        case "Buddy":
          return <BuddyPane space={space} onClose={close} />
        case "Run":
          return <RunPane place={place} space={space.id} view={view} onClose={close} />
        case "Target":
          return <TargetPane target={place.target} view={view} onOpen={open} onClose={close} />
      }
    }
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: it only follows the links inside.
      // biome-ignore lint/a11y/useKeyWithClickEvents: Enter on a link is a click.
      <div
        key={placeKey(place)}
        className="h-full min-w-0"
        onClick={follow(side)}
        onFocusCapture={() => {
          if (stage.last !== side) setStage((before) => ({ ...before, last: side }))
        }}
      >
        {body()}
      </div>
    )
  }

  const rail = <Rail space={space} view={view} stage={stage} onShow={show} />
  const head = (
    <div className="flex h-12 shrink-0 items-center gap-1 pr-2 pl-4">
      {railed ? null : (
        <Popover
          open={railOpen}
          onOpenChange={setRailOpen}
          align="start"
          aria-label={t("rail")}
          className="max-h-[70vh] w-72 overflow-y-auto p-0"
          trigger={<IconButton size="sm" icon={PanelLeft} label={t("rail")} />}
        >
          {rail}
        </Popover>
      )}
      <h1
        className="min-w-0 flex-1 truncate text-body font-semibold text-primary"
        title={space.note}
      >
        {space.name}
      </h1>
      {direct === null ? (
        <Menu
          align="end"
          open={choosing}
          onOpenChange={setChoosing}
          trigger={
            <IconButton size="sm" icon={MessageSquarePlus} label={t("keys.session")} shortcut="c" />
          }
          items={[
            { type: "label", key: "where", label: t("session.where") },
            ...places.map(({ id, name }) => ({
              key: id,
              icon: Folder,
              label: name,
              onSelect: () => newSession(id),
            })),
            { type: "separator", key: "line" },
            { key: "elsewhere", label: t("session.elsewhere"), onSelect: () => newSession() },
          ]}
        />
      ) : (
        <IconButton
          size="sm"
          icon={MessageSquarePlus}
          label={t("keys.session")}
          shortcut="c"
          onClick={start}
        />
      )}
      <IconButton
        size="sm"
        icon={Radio}
        label={t("live")}
        shortcut="l"
        pressed={live}
        onClick={toggleLive}
      />
      <SpaceMenu space={space} leaves />
    </div>
  )
  const shownAlone = stage.last === "beside" && stage.beside !== null ? stage.beside : stage.main
  const panel = live ? (
    <LivePanel
      news={view.news}
      since={visit.left}
      onOpen={openLast}
      onClose={() => setLive(false)}
    />
  ) : null

  return (
    <div className="flex h-full min-h-0 flex-col">
      {railed ? null : <div className="border-b border-subtle">{head}</div>}
      {missed.length > 0 && visit.left !== null && dismissed !== visit.back ? (
        <AwayStrip
          news={missed}
          since={visit.left}
          onSee={() => {
            setLive(true)
            setDismissed(visit.back)
          }}
          onDismiss={() => setDismissed(visit.back)}
        />
      ) : null}
      <div className="relative flex min-h-0 flex-1">
        {railed ? (
          <div className="flex w-64 shrink-0 flex-col border-r border-subtle bg-canvas/50">
            {head}
            <div className="min-h-0 flex-1">{rail}</div>
          </div>
        ) : null}
        <div className="min-w-0 flex-1">
          {two && stage.beside !== null ? (
            <SplitPane
              id="focus.stage"
              className="h-full"
              panes={[
                { id: "main", min: 380, default: "fill", children: pane(stage.main, "main") },
                {
                  id: "beside",
                  min: 380,
                  default: 520,
                  children: pane(stage.beside, "beside"),
                },
              ]}
            />
          ) : (
            pane(shownAlone, shownAlone === stage.main ? "main" : "beside")
          )}
        </div>
        {panel === null ? null : (
          <div
            className={
              roomy
                ? "w-80 shrink-0 border-l border-subtle"
                : "absolute inset-y-0 right-0 z-20 w-80 max-w-full border-l border-subtle bg-surface shadow-lg"
            }
          >
            {panel}
          </div>
        )}
      </div>
    </div>
  )
}

const Loading = () => (
  <div aria-busy className="flex h-full gap-4 p-4">
    <Skeleton className="hidden w-56 rounded-xl md:block" />
    <Skeleton className="flex-1 rounded-xl" />
  </div>
)

/** One space, read: everything about its subject, and Buddy beside. */
const Read = ({ summary }: { readonly summary: SpaceSummary }) => {
  const t = useT(SpacesWebMessages)
  const atom = spaceViewAtom(summary.space.id)
  const state = loadableOf(useAtomValue(atom))
  const refresh = useAtomRefresh(atom)
  if (state._tag === "Loading") return <Loading />
  // What was read before still shows: the connection's banner says the rest.
  const view = state._tag === "Ready" ? state.value : state.previous?.value
  return view === undefined ? (
    <ErrorState
      size="page"
      title={t("spaceFailed")}
      message={state._tag === "Failed" ? state.error : undefined}
      onRetry={refresh}
    />
  ) : (
    <Space summary={summary} view={view} />
  )
}

const SpacePage = ({ params }: { readonly params: Readonly<Record<string, string>> }) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const spaces = useAtomValue(spacesAtom)
  const refresh = useAtomRefresh(spacesAtom)
  const park = useAtomSet(parkSpaceAtom, { mode: "promiseExit" })
  if (AsyncResult.isInitial(spaces)) return <Loading />
  if (!AsyncResult.isSuccess(spaces)) {
    return <ErrorState size="page" title={t("failed")} onRetry={refresh} />
  }
  const summary = spaces.value.find(({ space }) => space.id === params.space)
  if (summary === undefined) {
    return (
      <PageNotFound
        title={t("gone")}
        description={t("goneHelp")}
        back={{ label: t("allSpaces"), href: hrefOf(FOCUS) }}
      />
    )
  }
  if (summary.space.parked) {
    const bringBack = async () => {
      const failure = failureTextOf(
        await park({ payload: { id: summary.space.id, parked: false } }),
      )
      if (failure !== null) toast({ tone: "danger", title: text(failure) })
    }
    return (
      <EmptyState
        size="hero"
        titleAs="h1"
        icon={Archive}
        title={summary.space.name}
        description={t("parkedHelp")}
        primary={
          <Button variant="primary" onClick={() => void bringBack()}>
            {t("bringBack")}
          </Button>
        }
      />
    )
  }
  return <Read key={summary.space.id} summary={summary} />
}

export default SpacePage
