import type { Text } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { IconButton, TwoStepButton } from "@daive/sdk/ui"
import {
  failureTextOf,
  navigate,
  pluginRoute,
  type SessionSideProps,
  type SideOpen,
  useHost,
} from "@daive/sdk/web"
import { RegistryContext, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Code, ExternalLink, Maximize2, Power, X } from "lucide-react"
import { useCallback, useContext, useEffect, useRef, useState } from "react"
import { VsCodeMessages } from "../../messages.ts"
import { type Beside, PLUGIN_ID } from "../../shared/index.ts"
import {
  checkEditorsAtom,
  editorsAtom,
  openAtOf,
  openEditor,
  openEditorAtom,
  stopBesideAtom,
} from "../data/editors.ts"
import { registerSide } from "../data/places.ts"
import { startsWhenShown, stoppedWhileLooking } from "../model/beside.ts"
import { BesideState } from "./BesideState.tsx"
import { EditorPlace } from "./EditorPlace.tsx"

/** The last segment of a folder's path: what the bar names it by. */
const nameOf = (folder: string): string => folder.split("/").filter(Boolean).at(-1) ?? folder

/** The page of VS Code in full screen on `folder`, coming from the session `from`. */
export const fullScreenRouteOf = (folder: string, from: string | null): string =>
  `${pluginRoute(PLUGIN_ID)}?folder=${encodeURIComponent(folder)}${
    from === null ? "" : `&from=${encodeURIComponent(from)}`
  }`

/**
 * VS Code beside the conversation, on `folder`: started when it shows (on `open` when a card asked
 * for a file), its state while it is not ready, else the place its frame shows over. Stopped while
 * I look, it says so; stopped while nobody looked, showing it again starts it.
 */
export const BesideBody = ({
  folder,
  open,
}: {
  readonly folder: string
  readonly open: SideOpen | null
}) => {
  const registry = useContext(RegistryContext)
  const host = useHost()
  const editors = useAtomValue(editorsAtom)
  const request = useAtomSet(openEditorAtom, { mode: "promiseExit" })
  const check = useAtomSet(checkEditorsAtom)
  const [refusal, setRefusal] = useState<Text | null>(null)
  const [stoppedHere, setStoppedHere] = useState(false)
  const beside: Beside | null = AsyncResult.isSuccess(editors) ? editors.value.beside : null
  const previous = useRef<Beside["_tag"] | null>(null)

  const start = useCallback(
    (at: SideOpen | null) => {
      setStoppedHere(false)
      void request({ payload: { folder, at: openAtOf(at), where: "beside" } }).then((exit) =>
        setRefusal(failureTextOf(exit)),
      )
    },
    [folder, request],
  )

  // Shown, and at each file a card asks for: started if needed, the window on those lines.
  useEffect(() => {
    start(open)
  }, [start, open])

  useEffect(() => {
    if (stoppedWhileLooking(previous.current, beside)) setStoppedHere(true)
    previous.current = beside?._tag ?? null
    // Stopped while nobody looked: showing it starts it again, now or when the page is seen again.
    const restart = () => {
      if (startsWhenShown(beside, stoppedHere, document.visibilityState === "visible")) start(null)
    }
    restart()
    document.addEventListener("visibilitychange", restart)
    return () => document.removeEventListener("visibilitychange", restart)
  }, [beside, start, stoppedHere])

  const inWindow = () => openEditor(registry, host, folder, openAtOf(open), "window")
  const state = (
    <BesideState
      beside={beside}
      refusal={refusal}
      stoppedHere={stoppedHere}
      onStart={() => start(open)}
      onWindow={inWindow}
      onCheck={() => check({ payload: undefined })}
    />
  )
  if (beside?._tag === "Ready" && refusal === null) return <EditorPlace folder={folder} />
  return <div className="relative flex min-h-0 flex-1 flex-col overflow-auto">{state}</div>
}

/**
 * The side of a session: Daive's bar of 36 px (the folder and its branch, `↗ Window`, `⛶`, `⏻`,
 * `✕`), then VS Code. Closing it keeps the frame warm above the pages.
 */
export const BesideSide = ({ session, folder, open, onClose }: SessionSideProps) => {
  const t = useT(VsCodeMessages)
  const registry = useContext(RegistryContext)
  const host = useHost()
  const editors = useAtomValue(editorsAtom)
  const stop = useAtomSet(stopBesideAtom)
  const root = useRef<HTMLDivElement | null>(null)
  const state = AsyncResult.isSuccess(editors) ? editors.value : null
  const running = state?.beside._tag === "Ready"
  const unsaved =
    state?.windows
      .filter((window) => window.beside)
      .reduce((count, window) => count + window.unsaved, 0) ?? 0

  useEffect(() => {
    const element = root.current
    if (element === null) return
    return registerSide(element)
  }, [])

  return (
    <div ref={root} tabIndex={-1} className="flex h-full min-h-0 flex-col outline-none">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-default px-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-small text-secondary">
          <Code aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate text-primary">{nameOf(folder)}</span>
          {session.worktree === null || session.worktree === undefined ? null : (
            <span className="truncate">{session.worktree.branch}</span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          <IconButton
            size="sm"
            icon={ExternalLink}
            label={t("side.window")}
            onClick={() => openEditor(registry, host, folder, openAtOf(open), "window")}
          />
          {running ? (
            <>
              <IconButton
                size="sm"
                icon={Maximize2}
                label={t("side.fullScreen")}
                onClick={() => navigate(fullScreenRouteOf(folder, session.id))}
              />
              <TwoStepButton
                size="sm"
                iconOnly
                icon={Power}
                label={t("side.stop")}
                confirmLabel={
                  unsaved > 0 ? t("side.stopUnsaved", { count: unsaved }) : t("side.stopConfirm")
                }
                onConfirm={() => stop({ payload: undefined })}
              />
            </>
          ) : null}
          <IconButton size="sm" icon={X} label={t("side.close")} onClick={onClose} />
        </span>
      </div>
      <BesideBody folder={folder} open={open} />
    </div>
  )
}
