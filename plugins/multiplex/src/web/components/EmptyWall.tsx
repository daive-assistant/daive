import { SessionKindMessages } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, EmptyState } from "@daive/sdk/ui"
import { useOpenPalette } from "@daive/sdk/web"
import { Command, Plus } from "lucide-react"
import { MultiplexMessages } from "../../messages.ts"

/** Two seats, drawn: what the wall is when something works. */
const Seats = () => (
  <div aria-hidden className="grid w-28 grid-cols-[2fr_1fr] gap-1">
    {[1, 2].map((seat) => (
      <div
        key={seat}
        className="flex h-10 items-center justify-center rounded border border-default font-mono text-small text-tertiary"
      >
        {seat}
      </div>
    ))}
  </div>
)

/**
 * The wall with nothing on it: what takes a tile here, and how to start something; what I took
 * off the wall is still counted.
 */
export const EmptyWall = ({
  onNewSession,
  off,
}: {
  readonly onNewSession: () => void
  /** How many tiles I took off the wall that Daive still holds. */
  readonly off: number
}) => {
  const t = useT(MultiplexMessages)
  const text = useText()
  const openPalette = useOpenPalette()
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4">
      <Seats />
      <EmptyState
        size="hero"
        title={t("emptyTitle")}
        description={t("emptyHelp")}
        primary={
          <Button icon={Plus} shortcut="c" onClick={onNewSession}>
            {text(SessionKindMessages.text("new"))}
          </Button>
        }
        secondary={
          <Button variant="secondary" icon={Command} shortcut="mod+k" onClick={() => openPalette()}>
            {t("launchAction")}
          </Button>
        }
        help={off === 0 ? undefined : `${t("off")} ${off}`}
      />
    </div>
  )
}
