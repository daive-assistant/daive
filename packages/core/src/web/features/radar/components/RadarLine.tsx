import type { Workspace } from "@daive/sdk/contracts"
import { RADAR_LIMITS } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Radar } from "lucide-react"
import type { ReactNode } from "react"
import { radarAtom } from "../data/radar.ts"
import { RadarWebMessages } from "../messages.ts"
import { radarLineOf } from "../model/radarModel.ts"

/**
 * What the collision radar says of a workspace, in a line and the few notes under it: what it
 * watches, what it found, and what it could not read. Words, never color alone.
 */
export const RadarLine = ({ workspace }: { readonly workspace: Workspace }) => {
  const t = useT(RadarWebMessages)
  const read = useAtomValue(radarAtom)
  const state = AsyncResult.isSuccess(read) ? read.value : null
  const line = state === null ? null : radarLineOf(state, workspace.id)
  const notes: Array<string> = []
  if (workspace.radar.watch && line !== null && line.off === null) {
    if (line.slow > 0) notes.push(t("lineSlow", { count: line.slow }))
    if (line.unreadable > 0) notes.push(t("lineUnreadable", { count: line.unreadable }))
    if (line.skipped > 0) notes.push(t("lineSkipped", { count: line.skipped }))
    if (line.leftOut > 0) {
      notes.push(t("lineLeftOut", { watched: RADAR_LIMITS.folders, count: line.leftOut }))
    }
  }
  const body: ReactNode = !workspace.radar.watch ? (
    t("lineOff")
  ) : line === null ? (
    t("lineLoading")
  ) : line.off !== null ? (
    <TextView text={line.off} />
  ) : line.folders < 2 ? (
    t("lineNothing")
  ) : (
    t("lineWatching", { folders: line.folders, clashes: line.clashes })
  )
  return (
    <div className="flex flex-col gap-0.5" data-testid="radar-line">
      <p className="inline-flex items-center gap-1.5 text-small text-secondary">
        <Radar aria-hidden className="size-3.5 shrink-0 text-tertiary" />
        <span>{body}</span>
      </p>
      {notes.map((note) => (
        <p key={note} className="pl-5 text-small text-tertiary">
          {note}
        </p>
      ))}
    </div>
  )
}
