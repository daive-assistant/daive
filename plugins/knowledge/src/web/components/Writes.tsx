import { TextView, useT } from "@daive/sdk/i18n/react"
import { Badge, Button, Menu, RelativeTime, toast } from "@daive/sdk/ui"
import { causeTextOf, SessionLink } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { Undo2 } from "lucide-react"
import { useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { Batch } from "../../shared/index.ts"
import { undoAtom } from "../data/knowledge.ts"
import { By } from "./looks.tsx"
import { useNames } from "./useNames.ts"

/** A write, and the way to take it back: alone, or with all its session wrote. */
const Write = ({ batch, siblings }: { readonly batch: Batch; readonly siblings: number }) => {
  const t = useT(KnowledgeMessages)
  const names = useNames()
  const undo = useAtomSet(undoAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const { session } = batch
  const run = async (what: "batch" | "session") => {
    setPending(true)
    const exit = await undo({
      payload:
        what === "session" && session !== null
          ? { _tag: "Session", session }
          : { _tag: "Batch", id: batch.id },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
      return
    }
    const { restored, kept } = exit.value
    toast({
      tone: kept.length === 0 ? "success" : "warning",
      icon: Undo2,
      title:
        kept.length === 0
          ? t("undo.done", { count: restored })
          : t("undo.kept", { count: restored, titles: names(kept) }),
    })
  }
  return (
    <li
      data-batch={batch.id}
      className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
    >
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <p className="text-body text-primary">
          {batch.titles.length === 0 ? t("write.untitled") : batch.titles.slice(0, 3).join(" · ")}
        </p>
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-small text-secondary">
          <By by={batch.by} />
          <span>
            {t("write.counts", {
              added: batch.added,
              changed: batch.changed,
              removed: batch.removed,
            })}
          </span>
          <RelativeTime at={batch.at} />
          {session !== null ? (
            <SessionLink session={session} />
          ) : batch.source === null ? null : (
            <span className="min-w-0 truncate">{batch.source}</span>
          )}
        </p>
      </div>
      {batch.undone ? (
        <Badge icon={Undo2}>{t("write.undone")}</Badge>
      ) : siblings > 1 ? (
        <Menu
          align="end"
          trigger={
            <Button size="sm" icon={Undo2} pending={pending}>
              {t("write.undo")}
            </Button>
          }
          items={[
            { key: "batch", label: t("write.undoOne"), onSelect: () => void run("batch") },
            {
              key: "session",
              label: t("write.undoSession", { count: siblings }),
              onSelect: () => void run("session"),
            },
          ]}
        />
      ) : (
        <Button size="sm" icon={Undo2} pending={pending} onClick={() => void run("batch")}>
          {t("write.undo")}
        </Button>
      )}
    </li>
  )
}

/** How many writes show at first, and how many more each time I ask. */
const FIRST = 6
const MORE = 20

/** The writes in the base that are kept, the newest first, each with its Undo: the latest, then all. */
export const Writes = ({ batches }: { readonly batches: ReadonlyArray<Batch> }) => {
  const t = useT(KnowledgeMessages)
  const [shown, setShown] = useState(FIRST)
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <ul className="flex min-w-0 flex-col divide-y divide-subtle">
        {batches.slice(0, shown).map((batch) => (
          <Write
            key={batch.id}
            batch={batch}
            siblings={
              batch.session === null
                ? 1
                : batches.filter((one) => one.session === batch.session && !one.undone).length
            }
          />
        ))}
      </ul>
      {batches.length > shown ? (
        <div>
          <Button size="sm" onClick={() => setShown(shown + MORE)}>
            {t("list.more")}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
