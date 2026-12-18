import { useT } from "@daive/sdk/i18n/react"
import { ChevronRight } from "lucide-react"
import { memo } from "react"
import { SessionsWebMessages } from "../../messages.ts"

/**
 * What the density `summary` folds between two rows it keeps, in one quiet line: « 9 steps ». A
 * click draws this turn alone in `normal`; the rest of the conversation stays in `summary`.
 */
export const StepsLine = memo(function StepsLine({
  count,
  seqs,
  onOpen,
}: {
  readonly count: number
  /** The entries it folds: a search or a thread finds them there. */
  readonly seqs: string
  readonly onOpen: () => void
}) {
  const t = useT(SessionsWebMessages)
  return (
    <button
      type="button"
      data-seqs={seqs}
      title={t("stepsOpen")}
      aria-expanded={false}
      onClick={onOpen}
      className="flex w-fit items-center gap-1.5 rounded-md px-1 py-0.5 text-small text-tertiary transition-colors hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
    >
      <ChevronRight aria-hidden className="size-3.5" />
      <span className="tabular-nums">{t("steps", { count })}</span>
    </button>
  )
})
