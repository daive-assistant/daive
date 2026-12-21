import type { ReviewHeader } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { CopyButton, Disclosure } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { MessageSquareText } from "lucide-react"
import { ReviewsWebMessages } from "../messages.ts"

/**
 * A review I sent, in the conversation: its round and counts, the message Claude got folded, and
 * the way to its notes in the Changes tab. It is drawn from the message alone, so it stays as it
 * was after a restart.
 */
export const ReviewCard = ({
  review,
  text,
  session,
}: {
  readonly review: ReviewHeader
  /** The message as Claude got it. */
  readonly text: string
  /** The session whose Changes tab it opens; none outside a session's page. */
  readonly session: string | null
}) => {
  const t = useT(ReviewsWebMessages)
  const title = t("roundLine", { round: review.round, notes: review.notes, files: review.files })
  return (
    <section
      aria-label={title}
      className="group ml-auto flex max-w-[85%] min-w-0 flex-col overflow-hidden rounded-lg border border-default bg-raised"
    >
      <header className="flex items-center gap-2 border-b border-subtle bg-sunken/50 px-3 py-1.5 text-small text-secondary">
        <MessageSquareText aria-hidden className="size-3.5 shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate font-medium text-primary">{title}</span>
        <CopyButton
          value={text}
          label={t("copy")}
          className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
        />
        {session === null ? null : (
          <a
            href={hrefOf(`/sessions/${session}/changes`)}
            className="shrink-0 font-medium text-accent underline-offset-2 hover:underline"
          >
            {t("openInChanges")}
          </a>
        )}
      </header>
      <div className="px-3 py-2">
        <Disclosure title={t("sentText")}>
          <pre className="max-h-96 overflow-auto font-mono text-mono-sm whitespace-pre-wrap text-secondary">
            {text}
          </pre>
        </Disclosure>
      </div>
    </section>
  )
}
