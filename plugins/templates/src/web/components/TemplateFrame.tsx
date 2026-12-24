import { useT } from "@daive/sdk/i18n/react"
import { Banner } from "@daive/sdk/ui"
import { TriangleAlert } from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { TemplatesMessages } from "../../messages.ts"
import {
  answerOf,
  BRIDGE,
  boundedHeight,
  FRAME_HEIGHT,
  frameMessageOf,
  type Refreshing,
  type ShowMessage,
} from "../../shared/bridge.ts"
import { type CompiledCode, documentOf } from "../../shared/frame.ts"
import type { FormAnswer, Values } from "../../shared/template.ts"

const followTheme = (changed: () => void) => {
  const observer = new MutationObserver(changed)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] })
  return () => observer.disconnect()
}

const themeNow = (): "light" | "dark" =>
  document.documentElement.dataset.theme === "dark" ? "dark" : "light"

export interface TemplateFrameProps {
  readonly code: CompiledCode
  readonly title: string
  readonly inputs: Values
  readonly data: Values
  /** `content`: as tall as the view says, bounded; `fill`: its parent's height, it scrolls. */
  readonly fit: "content" | "fill"
  /**
   * Hears how a form ends. `mine`: just after a gesture of mine in the page (a click in the view
   * counts): its code may be someone else's, and answers for me only then.
   */
  readonly onAnswer?: ((answer: FormAnswer, mine: boolean) => void) | undefined
  /** How its data stands, for a view that may ask for it again; without it, the view cannot. */
  readonly refresh?: Refreshing | undefined
  /** Hears the view ask for its data again, by my gesture (`mine`) or by itself (a timer). */
  readonly onRefresh?: ((force: boolean, mine: boolean) => void) | undefined
}

/**
 * A compiled template at work. Its code may come from anyone: it runs in a frame without origin and
 * without network (`shared/frame.ts`), and it and this page exchange the messages of
 * `shared/bridge.ts` alone, each checked, the frame known by its window.
 */
export const TemplateFrame = ({
  code,
  title,
  inputs,
  data,
  fit,
  onAnswer,
  refresh,
  onRefresh,
}: TemplateFrameProps) => {
  const t = useT(TemplatesMessages)
  const theme = useSyncExternalStore(followTheme, themeNow)
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState<number>(FRAME_HEIGHT.first)
  const [failure, setFailure] = useState<string | null>(null)
  const document = useMemo(() => documentOf({ code, title }), [code, title])
  const show: ShowMessage = {
    daive: BRIDGE,
    type: "show",
    inputs,
    data,
    theme,
    refresh: refresh ?? null,
  }
  const shown = JSON.stringify(show)
  const latest = useRef(shown)
  latest.current = shown
  const answering = useRef(onAnswer)
  answering.current = onAnswer
  const asking = useRef(onRefresh)
  asking.current = onRefresh

  /** The window the code runs in: the one frame inside the frame, once it is there. */
  const inside = (): Window | null => {
    const outer = frame.current?.contentWindow
    // Asked for one it does not have, a window of another origin throws.
    return outer == null || outer.length === 0 ? null : (outer[0] ?? null)
  }
  // Its origin is opaque: no other target can name it. What is sent is what it is there to show.
  const send = () => inside()?.postMessage(JSON.parse(latest.current), "*")

  // Before the frame says anything: what it says first is not said again.
  useLayoutEffect(() => {
    const heard = (event: MessageEvent) => {
      if (event.source === null || event.source !== inside()) return
      const message = frameMessageOf(event.data)
      if (message === null) return
      if (message.type === "ready") {
        setFailure(null)
        send()
      } else if (message.type === "height") setHeight(boundedHeight(message.height))
      else if (message.type === "failed") setFailure(message.message)
      else {
        const mine = navigator.userActivation?.isActive === true
        const answer = answerOf(message)
        if (answer !== null) answering.current?.(answer, mine)
        else if (message.type === "refresh") asking.current?.(message.force, mine)
      }
    }
    window.addEventListener("message", heard)
    return () => window.removeEventListener("message", heard)
  }, [])
  useEffect(() => {
    if (shown !== "") send()
  }, [shown])

  return (
    <div className={fit === "fill" ? "flex h-full min-h-0 flex-col" : "flex flex-col"}>
      {failure === null ? null : (
        <Banner tone="danger" icon={TriangleAlert} variant="page">
          <span className="font-medium">{t("frame.failed")}</span>
          <span className="block font-mono text-mono-sm break-words">{failure}</span>
        </Banner>
      )}
      <iframe
        ref={frame}
        key={`${code.jsHash} ${code.cssHash}`}
        title={t("frame.title", { title })}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={document}
        className={fit === "fill" ? "min-h-0 w-full flex-1 border-0" : "w-full border-0"}
        style={fit === "fill" ? undefined : { height }}
      />
    </div>
  )
}
