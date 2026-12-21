import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { radarAtom } from "../data/radar.ts"
import { clashLeadIn } from "../model/radarModel.ts"
import { ClashChip } from "./ClashChip.tsx"

/**
 * The `Clash` chip of a worktree that is on a side of a collision: the chip of the lead session
 * working in it, which opens the card. Nothing when the folder clashes with none.
 */
export const WorktreeClash = ({
  workspace,
  folder,
}: {
  readonly workspace: string
  readonly folder: string
}) => {
  const read = useAtomValue(radarAtom)
  const lead = AsyncResult.isSuccess(read) ? clashLeadIn(read.value, workspace, folder) : null
  return lead === null ? null : <ClashChip session={lead} compact />
}
