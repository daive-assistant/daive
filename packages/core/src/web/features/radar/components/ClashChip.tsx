import { useT } from "@daive/sdk/i18n/react"
import { Popover, Tooltip } from "@daive/sdk/ui"
import { type SideOpen, sessionAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Check, GitCompareArrows } from "lucide-react"
import { type ComponentProps, type ReactNode, useEffect, useState } from "react"
import { chipAtom, clashEndedAtom } from "../data/radar.ts"
import { RadarWebMessages } from "../messages.ts"
import { allTold, CLEARED_SHOWN_MS, othersOf } from "../model/radarModel.ts"
import { ClashCard } from "./ClashCard.tsx"

const CHIP =
  "inline-flex h-[22px] max-w-full shrink-0 items-center gap-1 rounded-md px-1.5 align-middle whitespace-nowrap text-caption font-medium ring-1 ring-inset"

/** The chip as a button: its hint on hover and focus, what opens it spread on the button. */
const ChipButton = ({
  hint,
  children,
  ref,
  className,
  ...props
}: ComponentProps<"button"> & { readonly hint: string; readonly children: ReactNode }) => (
  <Tooltip content={hint}>
    <button
      ref={ref}
      type="button"
      data-testid="clash-chip"
      className={`${CHIP} bg-waiting-soft text-waiting ring-waiting-line transition-colors duration-fast hover:ring-strong focus-visible:outline-2 focus-visible:outline-focus ${className ?? ""}`}
      {...props}
    >
      {children}
    </button>
  </Tooltip>
)

/** Says "No longer clashes" for a minute after `endedAt`, then nothing. */
const Cleared = ({ endedAt }: { readonly endedAt: number }) => {
  const t = useT(RadarWebMessages)
  const [shown, setShown] = useState(() => Date.now() - endedAt < CLEARED_SHOWN_MS)
  useEffect(() => {
    const left = endedAt + CLEARED_SHOWN_MS - Date.now()
    setShown(left > 0)
    if (left <= 0) return
    const timer = setTimeout(() => setShown(false), left)
    return () => clearTimeout(timer)
  }, [endedAt])
  if (!shown) return null
  return (
    <span className={`${CHIP} bg-neutral-soft text-neutral ring-neutral-line`} role="status">
      <Check aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{t("chipCleared")}</span>
    </span>
  )
}

/** The title of the session `id`, for the chip's words. */
const useTitle = (id: string | undefined): string | null => {
  const session = useAtomValue(sessionAtom(id ?? ""))
  return id === undefined ? null : (session?.title ?? null)
}

export interface ClashChipProps {
  readonly session: string
  /** Its one word: `Clash`. */
  readonly compact?: boolean | undefined
  /** Opens a file of the session's folder in a side of its page (`Open` of the card). */
  readonly openFile?: ((open: SideOpen) => void) | undefined
}

/**
 * The session's clash with another worktree, as a chip (`⇄ Clashes with Add SSO login`) that opens
 * the card of the collision; `✓ No longer clashes` for a minute once it ended; nothing otherwise,
 * nor while the radar is unread. The icon and the words say it, never the color alone.
 */
export const ClashChip = ({ session, compact = false, openFile }: ClashChipProps) => {
  const t = useT(RadarWebMessages)
  const chip = useAtomValue(chipAtom(session))
  const endedAt = useAtomValue(clashEndedAtom(session))
  const others = chip == null ? [] : othersOf(chip)
  const otherTitle = useTitle(others.length === 1 ? others[0] : undefined)
  if (chip === undefined) return null
  if (chip === null) return endedAt === null ? null : <Cleared endedAt={endedAt} />
  const told = allTold(chip)
  const words = compact
    ? told
      ? t("chipTold")
      : t("chipCompact")
    : told
      ? t("chipTold")
      : others.length === 1
        ? t("chipWith", { title: otherTitle ?? t("unknownSession") })
        : t("chipWithMany", { count: others.length })
  return (
    <Popover
      align="start"
      className="w-[640px] max-w-[calc(100vw-1rem)] p-0"
      aria-label={t("cardTitle")}
      focusPanel
      trigger={
        <ChipButton hint={t("chipHint")} aria-label={`${words}. ${t("chipHint")}`}>
          <GitCompareArrows aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{words}</span>
        </ChipButton>
      }
    >
      <div className="flex flex-col divide-y divide-default">
        {chip.clashes.map((clash, index) => (
          <ClashCard
            key={clash.id}
            id={clash.id}
            session={session}
            openFile={openFile}
            takeFocus={index === 0}
          />
        ))}
      </div>
    </Popover>
  )
}

/** `Host.SessionClash`: the chip, for a plugin that draws a session itself. */
export const SessionClash = ({
  session,
  compact,
}: {
  readonly session: string
  readonly compact?: boolean
}) => <ClashChip session={session} compact={compact} />
