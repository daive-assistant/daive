import { type Receipt, ReceiptsMessages } from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { ChevronRight } from "lucide-react"
import { useEffect, useRef } from "react"
import { claimPartsOf, linePartsOf, signalLookOf } from "../../model/receiptModel.ts"
import { useFold } from "./folds.tsx"
import { ReceiptPanel, SignalIcon, toneClass } from "./ReceiptPanel.tsx"

/**
 * The line under an answer: the conversation's flag as it stood at the end of this turn, how many
 * files it edited and commands it ran, the check the flag speaks of, the turn's cost and duration
 * (the one line a turn ends on); and, when Claude's last text
 * says tests pass that no passing check backs, that it says so. A click (or `r`, for the
 * last turn) unfolds what happened. Only the last turn's line is in color: an alert settled by the
 * next turn no longer alerts.
 */
export const ReceiptLine = ({
  receipt,
  foldKey,
  last,
  editedBefore,
  lastText,
  onShow,
}: {
  readonly receipt: Receipt
  /** The fold that keeps it open (`receiptFoldKey`). */
  readonly foldKey: string
  readonly last: boolean
  /** An edit that counts came by the end of this turn. */
  readonly editedBefore: boolean
  /** Claude's last text in the turn (`lastTextOf`): what it said of its checks. */
  readonly lastText: string | null
  /** Brings the call or the message of `seq` into view. */
  readonly onShow: (seq: number) => void
}) => {
  const t = useT(ReceiptsMessages)
  const text = useText()
  const [open, toggle] = useFold(foldKey, false)
  // Whether it was open at the last render: opened since, its panel takes the focus.
  const wasOpen = useRef(open)
  useEffect(() => {
    wasOpen.current = open
  })
  const look = signalLookOf(receipt, editedBefore)
  const f = useFormatters()
  const parts = [
    ...[...claimPartsOf(receipt, lastText), ...linePartsOf(receipt)].map(text),
    ...(receipt.costUsd === null ? [] : [f.usd(receipt.costUsd)]),
    ...(receipt.durationMs === null ? [] : [f.duration(receipt.durationMs)]),
  ]
  return (
    <div className="flex flex-col gap-1.5" data-receipt={foldKey}>
      <button
        type="button"
        aria-expanded={open}
        title={`${open ? t("close") : t("open")} (r)`}
        onClick={toggle}
        className="group flex w-full min-w-0 items-center gap-1.5 rounded-md py-0.5 text-left text-small text-tertiary transition-colors hover:text-secondary focus-visible:outline-2 focus-visible:outline-focus"
      >
        {look === null ? null : (
          <span
            className={`flex shrink-0 items-center gap-1.5 font-medium ${last ? toneClass(look.tone) : "text-secondary"}`}
          >
            <SignalIcon signal={look.signal} />
            {text(look.label)}
          </span>
        )}
        <span className="min-w-0 truncate tabular-nums">
          {[...(look === null ? [] : [""]), ...parts].join(" · ")}
        </span>
        <ChevronRight
          aria-hidden
          className={`size-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
        />
      </button>
      {open ? (
        <ReceiptPanel
          receipt={receipt}
          look={look}
          tinted={last}
          onShow={onShow}
          focus={!wasOpen.current}
        />
      ) : null}
    </div>
  )
}
