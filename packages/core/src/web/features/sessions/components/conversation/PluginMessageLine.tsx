import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { ChevronDown, ChevronRight } from "lucide-react"
import { useId, useState } from "react"
import { SessionsWebMessages } from "../../messages.ts"

/**
 * The line of a message a plugin sent with a label (`Round 7`): it is never drawn as a message of
 * mine. It unfolds on what Claude read, word for word.
 */
export const PluginMessageLine = ({
  label,
  text,
}: {
  readonly label: Text
  readonly text: string
}) => {
  const t = useT(SessionsWebMessages)
  const [open, setOpen] = useState(false)
  const body = useId()
  return (
    <section aria-label={t("pluginMessage")} className="flex flex-col gap-1">
      <p className="flex items-center gap-2 text-small text-secondary">
        <span aria-hidden className="h-px flex-1 bg-border" />
        <span className="min-w-0 truncate font-medium">
          <TextView text={label} />
        </span>
        <span aria-hidden className="h-px flex-1 bg-border" />
        {text === "" ? null : (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={open}
            aria-controls={body}
            onClick={() => setOpen((was) => !was)}
          >
            {open ? (
              <ChevronDown aria-hidden className="size-3.5" />
            ) : (
              <ChevronRight aria-hidden className="size-3.5" />
            )}
            {open ? t("pluginMessageHide") : t("pluginMessageShow")}
          </Button>
        )}
      </p>
      {open ? (
        <pre
          id={body}
          className="max-h-80 overflow-auto rounded-md bg-sunken p-3 text-small text-secondary break-words whitespace-pre-wrap"
        >
          {text}
        </pre>
      ) : null}
    </section>
  )
}
