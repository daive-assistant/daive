import type { AttentionItem, AttentionView } from "@daive/sdk/contracts"
import { pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  EmptyState,
  GroupLabel,
  List,
  ListSkeleton,
  Page,
  PageHeader,
} from "@daive/sdk/ui"
import { attentionAtom, hrefOf, loadableOf, usePageContext } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Bot, Inbox } from "lucide-react"
import { waitingBadgeAtom } from "../../automations/index.ts"
import { DeskRow, TIER_LOOKS } from "../components/DeskRow.tsx"
import { DeskWebMessages } from "../messages.ts"

/** The automations that wait for my go-ahead: until the desk shows them itself, a link to them. */
const AutomationsWaiting = () => {
  const t = useT(DeskWebMessages)
  const badge = useAtomValue(waitingBadgeAtom)
  if (badge === null) return null
  return (
    <div>
      <Button variant="secondary" icon={Bot} href={hrefOf("/automations")}>
        {t("automationsWaiting", { count: badge.count })}
      </Button>
    </div>
  )
}

/** Every line, under the name and the rule of its place. */
const DeskList = ({ items }: { readonly items: ReadonlyArray<AttentionItem> }) => {
  const t = useT(DeskWebMessages)
  const firstId = items[0]?.id
  return (
    <List
      aria-label={t("list")}
      items={items}
      getKey={(item) => item.id}
      grouped={(item) => item.tier}
      groupLabel={(group, count, id) => {
        const tier = group as AttentionItem["tier"]
        return (
          <GroupLabel
            id={id}
            tone={TIER_LOOKS[tier].tone === "danger" ? "danger" : "waiting"}
            icon={TIER_LOOKS[tier].icon}
            count={count}
            hint={t(`rule.${tier}`)}
          >
            {t(`tier.${tier}`)}
          </GroupLabel>
        )
      }}
      renderRow={(item) => <DeskRow item={item} first={item.id === firstId} />}
    />
  )
}

/**
 * `#/`: the desk, every thing that waits for me in one list, ranked by the server: what stops if I
 * say nothing, what blocks a work, what starts on my yes, what is broken, what is done and unread.
 * Each line says what waits, and the first why it is first; a click opens it where I answer.
 */
const DeskPage = () => {
  usePageContext({ owner: "core", kind: "page", fields: { page: pageField.technical("desk") } })
  const t = useT(DeskWebMessages)
  const view = useAtomValue(attentionAtom)
  // What the header says: how many things wait, and when Claude stops next.
  const summary = (value: AttentionView) =>
    value.nextDeadline === null
      ? t("waiting", { count: value.items.length })
      : `${t("waiting", { count: value.items.length })} · ${t("nextStop", { at: value.nextDeadline })}`
  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          description={AsyncResult.isSuccess(view) ? summary(view.value) : undefined}
          sticky={false}
        />
      }
    >
      <div className="flex flex-col gap-4">
        <AutomationsWaiting />
        <AsyncContent
          state={loadableOf(view)}
          skeleton={<ListSkeleton rows={5} />}
          errorTitle={t("readFailed")}
          isEmpty={(value) => value.items.length === 0}
          empty={
            <EmptyState
              icon={Inbox}
              size="hero"
              title={t("emptyTitle")}
              description={t("emptyDescription")}
            />
          }
        >
          {(value) => <DeskList items={value.items} />}
        </AsyncContent>
      </div>
    </Page>
  )
}

export default DeskPage
