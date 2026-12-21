import { useT } from "@daive/sdk/i18n/react"
import { useEffect, useRef } from "react"
import { VsCodeMessages } from "../../messages.ts"
import { focusFrame, frameStateOf, registerPlace, usePlacesVersion } from "../data/places.ts"
import { EditorSkeleton } from "./BesideState.tsx"

/**
 * Where the frame of `folder` shows: an empty box that tells the layer above the pages where to
 * put it (`EditorLayer`), the same `Skeleton`s under it while it loads. From the keyboard, a relay
 * passes the focus to the frame.
 */
export const EditorPlace = ({ folder }: { readonly folder: string }) => {
  const t = useT(VsCodeMessages)
  const ref = useRef<HTMLDivElement | null>(null)
  usePlacesVersion()

  useEffect(() => {
    const element = ref.current
    if (element === null) return
    return registerPlace(folder, element)
  }, [folder])

  const frame = frameStateOf(folder)
  return (
    <div className="relative min-h-0 flex-1">
      {frame === "loaded" ? null : (
        <EditorSkeleton
          label={t(frame === "reconnecting" ? "beside.reconnecting" : "beside.starting")}
          shown={frame === "reconnecting"}
        />
      )}
      <div ref={ref} className="absolute inset-0" />
      <button
        type="button"
        aria-label={t("beside.frame", { folder })}
        className="sr-only"
        onFocus={() => focusFrame(folder)}
      />
    </div>
  )
}
