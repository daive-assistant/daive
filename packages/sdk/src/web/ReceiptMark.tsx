import { CircleX, TriangleAlert } from "lucide-react"
import { type ReceiptSummary, ReceiptsMessages, type Text } from "../contracts/index.ts"
import { useText } from "../i18n/react.tsx"
import { TONE_DOT_TEXT, Tooltip } from "../ui/index.ts"

/** What a mark says of a summary: `null` for what it keeps quiet about. */
export interface ReceiptMarkLook {
  readonly signal: "stale" | "failed"
  readonly word: Text
  /** The longer sentence, for the tooltip and the accessible name. */
  readonly detail: Text
}

/**
 * What a row, a tile or a run says of what Claude did: only `stale` and `failed`, the two signals
 * that ask me to look. "No check seen" on every line would be noise; a green one, a promise.
 */
export const receiptMarkOf = (receipt: ReceiptSummary | null): ReceiptMarkLook | null => {
  if (receipt === null) return null
  switch (receipt.signal) {
    case "stale": {
      const [file] = receipt.editedAfter
      return {
        signal: "stale",
        word: ReceiptsMessages.text("markStale"),
        detail:
          file === undefined
            ? ReceiptsMessages.text("stale")
            : ReceiptsMessages.text("markStaleDetail", {
                file,
                others: Math.max(0, receipt.editedAfterCount - 1),
              }),
      }
    }
    case "failed":
      return {
        signal: "failed",
        word: ReceiptsMessages.text("markFailed"),
        detail: ReceiptsMessages.text("failed"),
      }
    default:
      return null
  }
}

export interface ReceiptMarkProps {
  /** `Session.receipt`, or a run's. */
  readonly receipt: ReceiptSummary | null | undefined
  /** The session still works (`sessionActivityOf`): nothing shows, nothing blinks mid-turn. */
  readonly working?: boolean | undefined
  /** The icon alone, its word as its name and its tooltip: where the room is short. */
  readonly iconOnly?: boolean | undefined
}

/**
 * The mark of a receipt: `TriangleAlert` in warning for an edit after the last check, `CircleX`
 * in danger for a failed one, each with its word, never the color alone. Silent while the session
 * works, and for any other signal.
 */
export const ReceiptMark = ({ receipt, working = false, iconOnly = false }: ReceiptMarkProps) => {
  const text = useText()
  const look = working ? null : receiptMarkOf(receipt ?? null)
  if (look === null) return null
  const Icon = look.signal === "stale" ? TriangleAlert : CircleX
  const tone = look.signal === "stale" ? "warning" : "danger"
  const word = text(look.word)
  const detail = text(look.detail)
  const glyph = <Icon aria-hidden className={`size-3.5 shrink-0 ${TONE_DOT_TEXT[tone]}`} />
  if (iconOnly) {
    return (
      <Tooltip content={detail}>
        <span
          role="img"
          aria-label={`${word}. ${detail}`}
          data-receipt={look.signal}
          className="inline-flex shrink-0"
        >
          {glyph}
        </span>
      </Tooltip>
    )
  }
  return (
    <span
      data-receipt={look.signal}
      title={detail}
      className="inline-flex shrink-0 items-center gap-1 text-small font-medium whitespace-nowrap text-secondary"
    >
      {glyph}
      {word}
    </span>
  )
}
