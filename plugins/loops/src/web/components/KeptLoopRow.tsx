import { issueText } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, ConfirmDialog, IconButton, KindIcon, Menu } from "@daive/sdk/ui"
import { causeTextOf, hrefOf, useHost, useLaunch } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { Ellipsis, Play, Repeat, SquarePen, Trash2, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { LoopsMessages } from "../../messages.ts"
import type { LoopDocument } from "../../shared/document.ts"
import type { LoopEntry } from "../../shared/rpcs.ts"
import { deleteLoopAtom } from "../data/atoms.ts"
import { titleOf } from "../model/list.ts"
import { loopRoute } from "../routes.ts"

const boundsOf = ({ rounds, hours, dollars }: LoopDocument) => ({ rounds, hours, dollars })

/** Asks before the file of a loop I keep goes; its runs stay. `onDone`: once it is gone. */
export const DeleteLoopDialog = ({
  entry,
  open,
  onOpenChange,
  onDone,
}: {
  readonly entry: LoopEntry
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onDone?: () => void
}) => {
  const t = useT(LoopsMessages)
  const host = useHost()
  const remove = useAtomSet(deleteLoopAtom, { mode: "promiseExit" })
  const name = entry.document?.label ?? entry.name
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      tone="danger"
      title={t("delete.title", { name })}
      body={
        <span className="flex flex-col gap-1">
          <span>{t("delete.body")}</span>
          <code className="font-mono text-mono-sm text-secondary">{`loops/${entry.name}.json`}</code>
        </span>
      }
      confirmLabel={t("delete.confirm")}
      onConfirm={async () => {
        const exit = await remove({ payload: { name: entry.name, base: entry.digest } })
        if (Exit.isFailure(exit)) throw exit.cause
        host.toast({ tone: "success", title: LoopsMessages.text("delete.done", { name }) })
        onDone?.()
      }}
      describeError={(cause) =>
        Cause.isCause(cause) ? <TextView text={causeTextOf(cause)} /> : null
      }
    />
  )
}

/** A loop I keep: its name, its goal, how it is done, Launch (the launch box), Edit, Delete. */
export const KeptLoopRow = ({
  entry,
  runs,
}: {
  readonly entry: LoopEntry
  /** How many of its runs are still listed. */
  readonly runs: number
}) => {
  const t = useT(LoopsMessages)
  const launch = useLaunch()
  const [deleting, setDeleting] = useState(false)
  const { document, issues } = entry
  const name = document?.label ?? entry.name
  const [problem] = issues
  return (
    <li
      data-loop={entry.name}
      className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-default bg-raised px-4 py-3 shadow-xs"
    >
      <KindIcon icon={Repeat} tint="aqua" size={36} label={t("kind")} />
      <div className="flex min-w-60 flex-1 flex-col gap-1">
        <a
          href={hrefOf(loopRoute(entry.name))}
          className="self-start truncate rounded-sm text-body font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-focus"
        >
          {name}
        </a>
        {document === null ? null : (
          <p className="truncate text-small text-secondary">{titleOf(document.goal)}</p>
        )}
        {problem !== undefined ? (
          <p className="flex min-w-0 items-start gap-1.5 text-small text-warning">
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
            <span className="min-w-0 break-words">
              {t("kept.problem")}. <TextView text={issueText(problem)} />
            </span>
          </p>
        ) : document === null ? null : (
          <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small text-secondary tabular-nums">
            {document.check === null ? (
              <span>{t("row.watch")}</span>
            ) : (
              <code className="max-w-60 truncate font-mono text-mono-sm text-primary">
                {document.check}
              </code>
            )}
            {document.until === null ? null : <span>{document.until}</span>}
            <span>{t("kept.bounds", boundsOf(document))}</span>
            <span>{t("kept.runs", { n: runs })}</span>
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          icon={Play}
          disabledReason={problem === undefined ? undefined : t("kept.problem")}
          onClick={() => launch({ targets: [], subject: { kind: "loop", name: entry.name } })}
        >
          {t("kept.launch")}
        </Button>
        <Button variant="secondary" size="sm" icon={SquarePen} href={hrefOf(loopRoute(entry.name))}>
          {t("kept.edit")}
        </Button>
        {document === null ? null : (
          <Menu
            align="end"
            trigger={<IconButton size="sm" icon={Ellipsis} label={t("kept.more", { name })} />}
            items={[
              {
                key: "delete",
                label: t("kept.delete"),
                icon: Trash2,
                tone: "danger",
                onSelect: () => setDeleting(true),
              },
            ]}
          />
        )}
      </div>
      <DeleteLoopDialog entry={entry} open={deleting} onOpenChange={setDeleting} />
    </li>
  )
}
