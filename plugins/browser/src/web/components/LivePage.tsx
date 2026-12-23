/**
 * The page as a picture. While a card asks about an element it is dimmed but for that element;
 * while I drive, it takes my mouse and my keyboard.
 */

import { useT, useText } from "@daive/sdk/i18n/react"
import { Skeleton } from "@daive/sdk/ui"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useEffect, useRef } from "react"
import { BrowserMessages } from "../../messages.ts"
import type { Asking, PanelInput } from "../../shared/index.ts"
import { frameAtom, inputAtom } from "../data/browser.ts"
import { keyInput, leaves, mouseInput, pastedInputs, pastes, queued } from "../model/keys.ts"

/** A base64 picture as an image's address, told by its first bytes. */
const pictureOf = (image: string): string => {
  const type = image.startsWith("PHN2")
    ? "image/svg+xml"
    : image.startsWith("iVBOR")
      ? "image/png"
      : "image/jpeg"
  return `data:${type};base64,${image}`
}

/** The page dimmed but for the element a card asks about, and its name under it. */
const Pointed = ({
  asking,
  width,
  height,
}: {
  readonly asking: Asking
  readonly width: number
  readonly height: number
}) => {
  const render = useText()
  const { box } = asking
  if (box === null || box.y + box.height > height || box.x + box.width > width) return null
  const share = (part: number, of: number) => `${(part / of) * 100}%`
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute rounded-md outline-2 outline-focus [box-shadow:0_0_0_100vmax_var(--color-scrim)]"
      style={{
        left: share(box.x, width),
        top: share(box.y, height),
        width: share(box.width, width),
        height: share(box.height, height),
      }}
    >
      <span className="absolute top-full left-0 mt-1 whitespace-nowrap rounded-sm bg-raised px-1.5 text-small text-primary">
        {asking.element === "" ? render(asking.label) : asking.element}
      </span>
    </div>
  )
}

/** Sends my inputs one batch after the other, so that they arrive in the order I made them. */
const useSender = (session: string) => {
  const send = useAtomSet(inputAtom, { mode: "promiseExit" })
  const waiting = useRef<ReadonlyArray<PanelInput>>([])
  const busy = useRef(false)
  return useCallback(
    (...inputs: ReadonlyArray<PanelInput>) => {
      waiting.current = queued(waiting.current, inputs)
      if (busy.current) return
      busy.current = true
      void (async () => {
        while (waiting.current.length > 0) {
          const batch = waiting.current.slice(0, 2000)
          waiting.current = waiting.current.slice(2000)
          await send({ payload: { session, inputs: batch } })
        }
        busy.current = false
      })()
    },
    [session, send],
  )
}

export const LivePage = ({
  session,
  title,
  asking,
  driving,
}: {
  readonly session: string
  readonly title: string
  readonly asking: Asking | null
  readonly driving: boolean
}) => {
  const t = useT(BrowserMessages)
  const frame = useAtomValue(frameAtom(session))
  const push = useSender(session)
  const area = useRef<HTMLDivElement>(null)
  const picture = useRef<HTMLImageElement>(null)
  const width = AsyncResult.isSuccess(frame) ? frame.value.width : 0

  // Taking the page puts the keyboard in it.
  useEffect(() => {
    if (driving) area.current?.focus()
  }, [driving])

  const at = (type: "down" | "up" | "move" | "wheel", event: MouseEvent) => {
    const shown = picture.current?.getBoundingClientRect()
    if (shown !== undefined) push(mouseInput(type, event, shown, { width }))
  }

  // Listened by hand: React's wheel listener cannot keep the panel from scrolling too.
  const wheel = useRef(at)
  wheel.current = at
  useEffect(() => {
    const element = area.current
    if (!driving || element === null) return
    const scroll = (event: WheelEvent) => {
      event.preventDefault()
      wheel.current("wheel", event)
    }
    element.addEventListener("wheel", scroll, { passive: false })
    return () => element.removeEventListener("wheel", scroll)
  }, [driving])

  if (!AsyncResult.isSuccess(frame)) {
    return <Skeleton className="m-3 h-full min-h-48 flex-1" />
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto bg-sunken p-3">
      <div
        ref={area}
        {...(driving
          ? {
              role: "application",
              "aria-label": t("page.live", { title }),
              tabIndex: 0,
              onMouseDown: (event) => {
                event.preventDefault()
                area.current?.focus()
                at("down", event.nativeEvent)
              },
              onMouseUp: (event) => at("up", event.nativeEvent),
              onMouseMove: (event) => at("move", event.nativeEvent),
              onContextMenu: (event) => event.preventDefault(),
              onKeyDown: (event) => {
                if (event.nativeEvent.isComposing || pastes(event)) return
                event.preventDefault()
                event.stopPropagation()
                if (leaves(event)) area.current?.blur()
                else push(keyInput("down", event))
              },
              onKeyUp: (event) => {
                if (!leaves(event)) push(keyInput("up", event))
              },
              onPaste: (event) => {
                event.preventDefault()
                push(...pastedInputs(event.clipboardData.getData("text")))
              },
            }
          : {})}
        className={`relative overflow-hidden rounded-md border ${
          driving
            ? "cursor-default border-accent ring-2 ring-accent focus-visible:outline-2 focus-visible:outline-focus"
            : "border-default"
        }`}
      >
        <img
          ref={picture}
          src={pictureOf(frame.value.image)}
          width={frame.value.width}
          height={frame.value.height}
          alt={t("view.picture", { title })}
          draggable={false}
          className="h-auto w-full select-none"
        />
        {asking === null ? null : (
          <Pointed asking={asking} width={frame.value.width} height={frame.value.height} />
        )}
      </div>
    </div>
  )
}
