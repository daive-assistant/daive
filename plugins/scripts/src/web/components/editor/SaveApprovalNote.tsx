import { useT } from "@daive/sdk/i18n/react"
import { Button, Chip, Popover } from "@daive/sdk/ui"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Files, LoaderCircle, RotateCcw, TriangleAlert } from "lucide-react"
import { useEffect, useRef } from "react"
import { ScriptMessages } from "../../../messages.ts"
import { saveApprovalAtom, savedScriptAtom } from "../../data/scripts.ts"

const TRIGGER =
  "flex h-7 items-center gap-1.5 rounded-md px-2 text-caption font-medium text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"

/**
 * Beside "Save": what a save approves beyond the `script.json` and `script.ts` the editor shows,
 * the other files of the folder, each marked when it changed since I last approved the folder.
 * Nothing when there are none. While its folder is read again (it changed, I saved it), the last
 * reading stays; the first one shows a spinner, a failed one a way to read it again.
 */
export const SaveApprovalNote = ({
  name,
  digest,
}: {
  /** The script, as saved. */
  readonly name: string
  /** Its folder's digest, followed live: a new one, or my save, reads the files again. */
  readonly digest: string
}) => {
  const t = useT(ScriptMessages)
  const saved = useAtomValue(savedScriptAtom)
  const atom = saveApprovalAtom(name)
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  // Read again when the folder changed, and after my save (which approves it, digest or not).
  const reading = `${digest}@${saved?.name === name ? saved.at : 0}`
  const read = useRef(reading)
  useEffect(() => {
    if (read.current === reading) return
    read.current = reading
    refresh()
  }, [reading, refresh])

  if (AsyncResult.isFailure(result)) {
    return (
      <Popover
        align="end"
        aria-label={t("approval.title")}
        className="flex w-72 flex-col items-start gap-2 p-3"
        trigger={
          <button type="button" className={TRIGGER} aria-label={t("approval.failed")}>
            <TriangleAlert aria-hidden className="size-3.5 text-warning" />
          </button>
        }
      >
        <p className="text-small text-primary">{t("approval.failed")}</p>
        <Button variant="secondary" size="sm" icon={RotateCcw} onClick={refresh}>
          {t("approval.retry")}
        </Button>
      </Popover>
    )
  }
  if (!AsyncResult.isSuccess(result)) {
    return (
      <span role="status" className="flex h-7 items-center px-2 text-tertiary">
        <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
        <span className="sr-only">{t("approval.loading")}</span>
      </span>
    )
  }
  const approval = result.value
  if (approval.others.length === 0) return null

  const changed = approval.others.filter((one) => one.changed).length
  return (
    <Popover
      align="end"
      aria-label={t("approval.title")}
      className="flex w-[380px] flex-col gap-2 p-3"
      onOpenChange={(open) => {
        if (open) refresh()
      }}
      trigger={
        <button type="button" className={TRIGGER}>
          <Files aria-hidden className="size-3.5" />
          {t("approval.others", { count: approval.others.length })}
          {approval.unseen ? (
            <Chip dot="waiting">{t("approval.unseenShort")}</Chip>
          ) : changed > 0 ? (
            <Chip dot="waiting">{t("approval.changedCount", { count: changed })}</Chip>
          ) : null}
        </button>
      }
    >
      <h3 className="font-medium text-primary text-small">{t("approval.title")}</h3>
      <p className="text-small text-secondary">{t("approval.body")}</p>
      {approval.unseen ? (
        <p className="flex items-start gap-1.5 text-small text-primary">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
          {t("approval.unseen")}
        </p>
      ) : null}
      <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto">
        {approval.others.map((one) => (
          <li key={one.path} className="flex min-w-0 flex-wrap items-center gap-2">
            <code className="min-w-0 truncate rounded-sm bg-sunken px-1 font-mono text-[12px] text-primary">
              {one.path}
            </code>
            {one.changed && !approval.unseen ? (
              <Chip dot="waiting">{t("approval.changed")}</Chip>
            ) : null}
          </li>
        ))}
      </ul>
    </Popover>
  )
}
