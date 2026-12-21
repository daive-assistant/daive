import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useRef, useState } from "react"
import { editorsAtom, frameAtom, frameKeyOf, frameUrlOf } from "../data/editors.ts"
import {
  framePlaces,
  hiddenSince,
  isFrame,
  placeOf,
  setFrame,
  setHidden,
  setLoaded,
  usePlacesVersion,
} from "../data/places.ts"
import { type Box, clipPathOf, framesKept, nextChangeOf } from "../model/frames.ts"

/** What a frame may do: never take the page elsewhere. */
const SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads allow-modals"

/** The box of `element` on the screen. */
const boxOf = (element: Element): Box => {
  const rect = element.getBoundingClientRect()
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
}

/** The part of the screen the ancestors of `element` that crop it show, with the corners of the nearest. */
const clipOf = (element: HTMLElement): { readonly clip: Box | null; readonly radius: string } => {
  let clip: Box | null = null
  let radius = ""
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    const style = getComputedStyle(at)
    if (style.overflowX === "visible" && style.overflowY === "visible") continue
    const box = boxOf(at)
    if (radius === "") radius = style.borderTopLeftRadius
    if (clip === null) clip = box
    else {
      const top = Math.max(clip.top, box.top)
      const left = Math.max(clip.left, box.left)
      const bottom = Math.min(clip.top + clip.height, box.top + box.height)
      const right = Math.min(clip.left + clip.width, box.left + box.width)
      clip = { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
    }
  }
  return { clip, radius }
}

/**
 * One frame of VS Code, `position: fixed` above the pages: it follows its place at each frame of
 * the screen while it has one (folding the sidebar moves the side without resizing it, which a
 * `ResizeObserver` would not see), and stays as it was, hidden and inert, while it has none. It is
 * never moved in the page: moving it would load it again.
 */
const PlacedFrame = ({ folder, src }: { readonly folder: string; readonly src: string }) => {
  const ref = useRef<HTMLIFrameElement | null>(null)

  useEffect(() => {
    const element = ref.current
    if (element === null) return
    setFrame(folder, element)
    let last = ""
    let request = 0
    const follow = () => {
      const place = placeOf(folder)
      if (place === null) {
        const hidden = "hidden"
        if (last !== hidden) {
          element.style.visibility = "hidden"
          element.inert = true
          last = hidden
        }
      } else {
        const box = boxOf(place)
        const { clip, radius } = clipOf(place)
        const clipPath = clipPathOf(box, clip, radius)
        const now = `${box.top}:${box.left}:${box.width}:${box.height}:${clipPath}`
        if (now !== last) {
          element.style.visibility = "visible"
          element.inert = false
          element.style.top = `${box.top}px`
          element.style.left = `${box.left}px`
          element.style.width = `${box.width}px`
          element.style.height = `${box.height}px`
          element.style.clipPath = clipPath
          last = now
        }
      }
      request = requestAnimationFrame(follow)
    }
    request = requestAnimationFrame(follow)
    return () => {
      cancelAnimationFrame(request)
      setFrame(folder, null)
    }
  }, [folder])

  return (
    <iframe
      ref={ref}
      title={folder}
      src={src}
      sandbox={SANDBOX}
      allow="clipboard-read; clipboard-write"
      data-daive-vscode=""
      onLoad={() => setLoaded(folder)}
      className="fixed z-[5] border-0 bg-transparent"
      style={{ visibility: "hidden", top: 0, left: 0, width: 0, height: 0 }}
    />
  )
}

/** The frame of `folder` once the server said where it points, in the run `run` of code-server. */
const EditorFrame = ({ folder, run }: { readonly folder: string; readonly run: string }) => {
  const frame = useAtomValue(frameAtom(frameKeyOf(run, folder)))
  if (!AsyncResult.isSuccess(frame) || frame.value.frame === null) return null
  return (
    <PlacedFrame folder={folder} src={frameUrlOf(window.location.hostname, frame.value.frame)} />
  )
}

/**
 * Mounted once for the whole app (`overlays`): the frames of VS Code beside the conversation,
 * above the pages, under the menus, dialogs and toasts. It keeps the frame seen and one other for
 * 5 minutes; a document hidden 10 minutes loses them all (their connections close, code-server may
 * stop), and they come back when it shows again. A click in a frame gives the page's menus their
 * outside click.
 */
export const EditorLayer = () => {
  usePlacesVersion()
  const editors = useAtomValue(editorsAtom)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const seen = () => setHidden(document.visibilityState === "hidden" ? Date.now() : null)
    seen()
    document.addEventListener("visibilitychange", seen)
    // A frame takes the focus: the page's menus hear the click they did not get.
    const blurred = () =>
      setTimeout(() => {
        if (!isFrame(document.activeElement)) return
        document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))
        document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
      }, 0)
    window.addEventListener("blur", blurred)
    return () => {
      document.removeEventListener("visibilitychange", seen)
      window.removeEventListener("blur", blurred)
    }
  }, [])

  const places = framePlaces()
  const hidden = hiddenSince()
  const next = nextChangeOf(now, places, hidden)
  useEffect(() => {
    if (next === null) return
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()) + 50)
    return () => clearTimeout(timer)
  }, [next])
  // Whatever changed in the store, the clock of the decision is now.
  const shape = places.map((place) => `${place.folder}\u0000${place.leftAt}`).join("\n")
  useEffect(() => {
    setNow(Date.now())
  }, [shape, hidden])

  const beside = AsyncResult.isSuccess(editors) ? editors.value.beside : null
  if (beside === null || beside._tag !== "Ready") return null
  return (
    <>
      {framesKept(now, places, hidden).map((folder) => (
        <EditorFrame key={frameKeyOf(beside.run, folder)} folder={folder} run={beside.run} />
      ))}
    </>
  )
}
