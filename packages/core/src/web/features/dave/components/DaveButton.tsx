import { sessionStatusLookOf } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Tooltip } from "@daive/sdk/ui"
import { useShortcut } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Sparkles } from "lucide-react"
import { SessionStatus } from "../../sessions/index.ts"
import { daveSessionAtom } from "../data/dave.ts"
import { DaveWebMessages } from "../messages.ts"

/** What the panel's button controls. */
export const DAVE_PANEL = "daive-dave"

/**
 * Dave's round button in the rail: it unfolds and folds its panel (`g d` too), and carries the
 * mark of its session while it works, waits for me or failed (an icon and its word, not a color
 * alone).
 */
export const DaveButton = ({
  open,
  onToggle,
}: {
  readonly open: boolean
  readonly onToggle: () => void
}) => {
  const t = useT(DaveWebMessages)
  const session = useAtomValue(daveSessionAtom)
  useShortcut(
    {
      id: "dave.toggle",
      keys: ["g d"],
      scope: "global",
      group: DaveWebMessages.text("keys"),
      label: DaveWebMessages.text("keys.toggle"),
      run: onToggle,
    },
    [onToggle],
  )
  const look = session === null ? "idle" : sessionStatusLookOf(session)
  return (
    <span className="relative">
      <Tooltip side="left" shortcut="g d" content={t("open")}>
        <button
          type="button"
          aria-label={t("open")}
          aria-expanded={open}
          aria-controls={open ? DAVE_PANEL : undefined}
          onClick={onToggle}
          className="flex size-11 items-center justify-center rounded-full bg-linear-to-br from-brand-from to-brand-to text-primary-fg shadow-md ring-2 ring-canvas transition-transform duration-base ease-out hover:scale-110 focus-visible:outline-2 focus-visible:outline-focus active:scale-90 aria-expanded:ring-focus"
        >
          <Sparkles aria-hidden className="size-5" />
        </button>
      </Tooltip>
      {session === null || look === "idle" || look === "new" ? null : (
        <span className="pointer-events-none absolute -right-1 -bottom-1 flex rounded-full bg-raised p-0.5 shadow-sm ring-1 ring-default">
          <SessionStatus session={session} iconOnly />
        </span>
      )}
    </span>
  )
}
