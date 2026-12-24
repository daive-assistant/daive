import { TextView, useT } from "@daive/sdk/i18n/react"
import { Badge, Disclosure, IconButton, RelativeTime, toast } from "@daive/sdk/ui"
import { causeTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { MessageSquare, NotebookPen, ShieldAlert, Target, X } from "lucide-react"
import { useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import type { InboxItem } from "../../shared/index.ts"
import { skipItemAtom } from "../data/knowledge.ts"

const ICONS = { session: MessageSquare, target: Target, note: NotebookPen } as const

/** Something the agent will read, unless I take it out. */
const Item = ({ item }: { readonly item: InboxItem }) => {
  const t = useT(KnowledgeMessages)
  const skip = useAtomSet(skipItemAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const Icon = ICONS[item.what]
  return (
    <li className="flex min-w-0 items-start gap-2 py-1.5 text-small">
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="break-words text-primary">{item.title}</span>
        <span className="flex flex-wrap items-center gap-x-2 text-tertiary">
          {t(`inbox.${item.what}`)}
          <RelativeTime at={item.at} />
          {item.outside ? (
            <Badge tone="warning" icon={ShieldAlert}>
              {t("outside")}
            </Badge>
          ) : null}
        </span>
      </span>
      <IconButton
        size="sm"
        icon={X}
        label={t("inbox.skip", { title: item.title })}
        pending={pending}
        onClick={async () => {
          setPending(true)
          const exit = await skip({ payload: { id: item.id } })
          setPending(false)
          if (Exit.isFailure(exit)) {
            toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
          }
        }}
      />
    </li>
  )
}

/** What waits for the agent: the sessions that ended, what was closed in my tools, my notes. */
export const Inbox = ({ items }: { readonly items: ReadonlyArray<InboxItem> }) => {
  const t = useT(KnowledgeMessages)
  return items.length === 0 ? null : (
    <Disclosure title={t("inbox.waiting", { count: items.length })}>
      <ul className="flex min-w-0 flex-col divide-y divide-subtle">
        {items.map((item) => (
          <Item key={item.id} item={item} />
        ))}
      </ul>
    </Disclosure>
  )
}
