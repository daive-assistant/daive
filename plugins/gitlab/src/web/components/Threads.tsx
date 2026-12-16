import { useT } from "@daive/sdk/i18n/react"
import { Button, Dialog, Spinner } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, Check, Copy, MessageSquare, ShieldAlert } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { GitLabMessages } from "../../messages.ts"
import { detailAtom } from "../data/detail.ts"
import { unresolvedThreadsOf, withoutDraftPrefix } from "../model/detail.ts"
import { threadsInOrder, threadsMessage } from "../model/threads.ts"
import { DiscussionCard } from "./Discussions.tsx"

const SAID_MS = 1500

/** Copies the threads as text, to paste where I want them; says in place that it did. */
const CopyThreads = ({ text }: { readonly text: string }) => {
  const t = useT(GitLabMessages)
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = async () => {
    clearTimeout(timer.current)
    let outcome: "copied" | "failed" = "copied"
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      outcome = "failed"
    }
    setState(outcome)
    timer.current = setTimeout(() => setState("idle"), SAID_MS)
  }
  return (
    <>
      <span role="status" className="text-small text-secondary">
        {state === "copied"
          ? t("threads.copied")
          : state === "failed"
            ? t("threads.copyFailed")
            : ""}
      </span>
      <Button
        variant="secondary"
        icon={state === "copied" ? Check : Copy}
        onClick={() => void copy()}
      >
        {t("threads.copy")}
      </Button>
    </>
  )
}

/**
 * The unresolved threads of a merge request, as Daive holds them: each whole, by place, with the
 * way to GitLab, where they are answered and resolved, and the text that quotes them to copy.
 * Nothing is written on GitLab, nothing is sent to a session.
 */
export const ThreadsDialog = ({
  reference,
  open,
  onOpenChange,
}: {
  readonly reference: string
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}) => {
  const t = useT(GitLabMessages)
  const detail = useAtomValue(detailAtom(reference))
  const value = AsyncResult.isSuccess(detail) ? detail.value : null
  const threads = value === null ? [] : threadsInOrder(unresolvedThreadsOf(value.discussions))
  const body = AsyncResult.isInitial(detail) ? (
    <p className="flex items-center gap-2 py-6 text-small text-secondary">
      <Spinner size={14} />
      {t("threads.reading")}
    </p>
  ) : value === null ? (
    <p role="alert" className="py-6 text-small text-danger">
      {t("threads.cannotRead")}
    </p>
  ) : threads.length === 0 ? (
    <p className="py-6 text-small text-secondary">{t("threads.none")}</p>
  ) : (
    <div className="flex flex-col gap-3">
      <p className="flex gap-2 rounded-lg bg-waiting-soft px-3 py-2 text-small text-waiting ring-1 ring-waiting-line ring-inset">
        <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t("threads.shield")}
      </p>
      {threads.map((thread) => (
        <DiscussionCard key={thread.id} discussion={thread} />
      ))}
    </div>
  )
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={t("threads.title")}
      description={
        value === null
          ? reference
          : `${reference} · ${withoutDraftPrefix(value.mergeRequest.title)}`
      }
      footer={
        <>
          {value === null || threads.length === 0 ? null : (
            <CopyThreads text={threadsMessage(reference, threads)} />
          )}
          {value === null ? null : (
            <Button
              variant="primary"
              iconEnd={ArrowUpRight}
              href={value.mergeRequest.url}
              target="_blank"
              rel="noreferrer noopener"
            >
              {t("threads.answerOnGitLab")}
            </Button>
          )}
        </>
      }
    >
      {body}
    </Dialog>
  )
}

/** The amber count of unresolved threads, opening the threads dialog. */
export const ThreadsButton = ({
  reference,
  count,
}: {
  readonly reference: string
  readonly count: number
}) => {
  const t = useT(GitLabMessages)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("threads.button", { count })}
        title={t("threads.button", { count })}
        className="inline-flex h-control-sm items-center gap-1 rounded-md px-1.5 text-small font-medium text-waiting hover:bg-waiting-soft focus-visible:outline-2 focus-visible:outline-focus"
      >
        <MessageSquare aria-hidden className="size-3.5" />
        {count}
      </button>
      {open ? <ThreadsDialog reference={reference} open={open} onOpenChange={setOpen} /> : null}
    </>
  )
}
