/** Who drives, with the way to change it; and the box of the page that blocks it. */

import { useT } from "@daive/sdk/i18n/react"
import { Button, Input } from "@daive/sdk/ui"
import { CircleHelp, Hand as HandIcon, MousePointerClick } from "lucide-react"
import { useState } from "react"
import { BrowserMessages } from "../../messages.ts"
import type { Asking, Dialog } from "../../shared/index.ts"

export const HandBar = ({
  mine,
  asking,
  onToggle,
}: {
  readonly mine: boolean
  readonly asking: Asking | null
  readonly onToggle: () => void
}) => {
  const t = useT(BrowserMessages)
  const Icon = mine ? HandIcon : asking === null ? MousePointerClick : CircleHelp
  return (
    <div className="flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-small">
      <Icon aria-hidden className={`size-3.5 shrink-0 ${mine ? "text-accent" : ""}`} />
      <p role="status" className="min-w-0 flex-1 truncate">
        {mine
          ? t("hand.me")
          : asking === null
            ? t("hand.claude")
            : t("state.waits", { element: asking.element })}
      </p>
      <Button size="sm" variant={mine ? "primary" : "secondary"} onClick={onToggle}>
        {mine ? t("hand.give") : t("hand.take")}
      </Button>
    </div>
  )
}

export const DialogBox = ({
  dialog,
  mine,
  onAnswer,
}: {
  readonly dialog: Dialog
  readonly mine: boolean
  readonly onAnswer: (accept: boolean, text?: string) => void
}) => {
  const t = useT(BrowserMessages)
  const [text, setText] = useState("")
  const reason = mine ? undefined : t("dialog.needsHand")
  return (
    <div role="alert" className="flex shrink-0 flex-col gap-2 border-b border-default px-3 py-2">
      <p className="text-small">{t("dialog.asks", { text: dialog.text })}</p>
      <div className="flex items-center gap-2">
        {dialog.kind === "prompt" && mine ? (
          <Input
            size="sm"
            aria-label={t("dialog.answer")}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          disabledReason={reason}
          onClick={() => onAnswer(false)}
        >
          {t("dialog.dismiss")}
        </Button>
        <Button
          size="sm"
          disabledReason={reason}
          onClick={() => onAnswer(true, dialog.kind === "prompt" ? text : undefined)}
        >
          {t("dialog.accept")}
        </Button>
      </div>
    </div>
  )
}
