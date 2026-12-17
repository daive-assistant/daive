import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, Chip, Popover } from "@daive/sdk/ui"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult, Atom } from "effect/reactivity"
import { Files, LoaderCircle, RotateCcw, ShieldCheck, TriangleAlert } from "lucide-react"
import { useEffect, useRef } from "react"
import { ScriptMessages } from "../../../messages.ts"
import type { DeclaredWrite, SaveApproval } from "../../../shared/rpcs.ts"
import { saveApprovalAtom, savedScriptAtom } from "../../data/scripts.ts"
import { newWritesOf } from "../../model/writes.ts"

const TRIGGER =
  "flex h-7 items-center gap-1.5 rounded-md px-2 text-caption font-medium text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"

/** A new script has no folder yet: nothing is read for it. */
const nothingRead: Atom.Atom<AsyncResult.AsyncResult<SaveApproval, unknown>> = Atom.make(
  AsyncResult.initial<SaveApproval, unknown>(),
)

/**
 * What saving the script `name` approves, as its folder is on disk, read again when its digest
 * changes and after each of my saves of it (which approves it, digest or not). While it is read
 * again, the last reading stays. `null`: a script not saved yet.
 */
export const useSaveApproval = (name: string | null, digest: string | undefined) => {
  const saved = useAtomValue(savedScriptAtom)
  const atom = name === null ? nothingRead : saveApprovalAtom(name)
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const reading = `${digest ?? ""}@${saved !== null && saved.name === name ? saved.at : 0}`
  const read = useRef(reading)
  useEffect(() => {
    if (read.current === reading) return
    read.current = reading
    refresh()
  }, [reading, refresh])
  return { result, refresh }
}

/**
 * Beside "Save": what a save approves beyond the code the editor shows. First the writes the
 * script would then make without asking me, as the editor declares them (the draft, not the disk),
 * each marked when the folder as I approved it did not declare it; then the other files of the
 * folder, each marked when it changed since I last approved it; and, when the folder on disk is
 * not the one I approved, that saving approves it as it is. Nothing when there is nothing of that.
 * While a declared name is no write of today (`notWrites`), a save approves nothing (the server
 * records none): it says so, and marks those names. The first reading shows a spinner, a failed
 * one a way to read it again.
 */
export const SaveApprovalNote = ({
  result,
  refresh,
  writes,
  notWrites,
}: {
  readonly result: AsyncResult.AsyncResult<SaveApproval, unknown>
  readonly refresh: () => void
  /** The writes the editor's `script.json` declares, by what they do. */
  readonly writes: ReadonlyArray<DeclaredWrite>
  /** Those of `writes` that no function of this Daive offers as a write today. */
  readonly notWrites: ReadonlySet<string>
}) => {
  const t = useT(ScriptMessages)
  const text = useText()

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
  const others = approval.others
  if (writes.some((one) => notWrites.has(one.function))) {
    return <ApprovesNothing writes={writes} notWrites={notWrites} />
  }
  if (approval.approved && others.length === 0 && writes.length === 0) return null

  const fresh = newWritesOf(
    writes.map((one) => one.function),
    approval,
  )
  const changed = others.filter((one) => one.changed).length
  const summary =
    writes.length > 0
      ? t("approval.writesAndFiles", { writes: writes.length, files: others.length })
      : others.length > 0
        ? t("approval.others", { count: others.length })
        : t("approval.notApprovedShort")
  return (
    <Popover
      align="end"
      aria-label={t("approval.title")}
      className="flex w-[400px] flex-col gap-3 p-3"
      onOpenChange={(open) => {
        if (open) refresh()
      }}
      trigger={
        <button type="button" className={TRIGGER}>
          {writes.length > 0 ? (
            <ShieldCheck aria-hidden className="size-3.5" />
          ) : others.length > 0 ? (
            <Files aria-hidden className="size-3.5" />
          ) : (
            <TriangleAlert aria-hidden className="size-3.5 text-warning" />
          )}
          {summary}
          {fresh.size > 0 && !approval.unseen ? (
            <Chip dot="waiting">{t("approval.newCount", { count: fresh.size })}</Chip>
          ) : null}
          {approval.unseen ? (
            <Chip dot="waiting">{t("approval.unseenShort")}</Chip>
          ) : changed > 0 ? (
            <Chip dot="waiting">{t("approval.changedCount", { count: changed })}</Chip>
          ) : !approval.approved && (writes.length > 0 || others.length > 0) ? (
            <Chip dot="waiting">{t("approval.changedShort")}</Chip>
          ) : null}
        </button>
      }
    >
      <h3 className="font-medium text-primary text-small">{t("approval.title")}</h3>
      {approval.unseen ? (
        <p className="flex items-start gap-1.5 text-small text-primary">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
          {t("approval.unseen")}
        </p>
      ) : approval.approved ? null : (
        <p className="flex items-start gap-1.5 text-small text-primary">
          <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
          {approval.shownChanged.length === 0
            ? t("approval.notApproved")
            : t("approval.notApprovedFiles", { files: approval.shownChanged.join(", ") })}
        </p>
      )}
      {writes.length === 0 ? null : (
        <section className="flex flex-col gap-1.5">
          <h4 className="font-medium text-caption text-secondary">{t("approval.writesTitle")}</h4>
          <p className="text-small text-secondary">{t("approval.writesBody")}</p>
          <ul className="flex flex-col gap-1">
            {writes.map((one) => (
              <li key={one.function} className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-small text-primary">{text(one.label)}</span>
                <code className="font-mono text-caption text-tertiary">{one.function}</code>
                {fresh.has(one.function) ? (
                  <Chip dot="waiting">{t("approval.newWrite")}</Chip>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      )}
      {others.length === 0 ? null : (
        <section className="flex flex-col gap-1.5">
          <h4 className="font-medium text-caption text-secondary">{t("approval.filesTitle")}</h4>
          <p className="text-small text-secondary">{t("approval.body")}</p>
          <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto">
            {others.map((one) => (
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
        </section>
      )}
    </Popover>
  )
}

/**
 * The note while the script declares a name that no function of this Daive offers as a write
 * today: saving approves nothing, neither those writes nor the folder, and each such name is marked.
 */
const ApprovesNothing = ({
  writes,
  notWrites,
}: {
  readonly writes: ReadonlyArray<DeclaredWrite>
  readonly notWrites: ReadonlySet<string>
}) => {
  const t = useT(ScriptMessages)
  const text = useText()
  return (
    <Popover
      align="end"
      aria-label={t("approval.title")}
      className="flex w-[400px] flex-col gap-3 p-3"
      trigger={
        <button type="button" className={TRIGGER}>
          <TriangleAlert aria-hidden className="size-3.5 text-warning" />
          {t("approval.nothingShort")}
        </button>
      }
    >
      <h3 className="font-medium text-primary text-small">{t("approval.title")}</h3>
      <p className="flex items-start gap-1.5 text-small text-primary">
        <TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
        {t("approval.nothing")}
      </p>
      <section className="flex flex-col gap-1.5">
        <h4 className="font-medium text-caption text-secondary">{t("approval.declaredTitle")}</h4>
        <ul className="flex flex-col gap-1">
          {writes.map((one) => (
            <li key={one.function} className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-small text-primary">{text(one.label)}</span>
              <code className="font-mono text-caption text-tertiary">{one.function}</code>
              {notWrites.has(one.function) ? (
                <Chip dot="waiting">{t("approval.notAWrite")}</Chip>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </Popover>
  )
}
