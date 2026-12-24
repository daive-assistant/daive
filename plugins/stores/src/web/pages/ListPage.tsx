import { issueText, pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Card,
  EmptyState,
  IconButton,
  IssueList,
  KindIcon,
  ListSkeleton,
  Menu,
  Page,
  PageHeader,
} from "@daive/sdk/ui"
import { hrefOf, loadableOf, usePageContext } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Database, EllipsisVertical, Plus, SlidersHorizontal, Trash2 } from "lucide-react"
import { useState } from "react"
import { StoresMessages } from "../../messages.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import type { StoreEntry } from "../../shared/rpcs.ts"
import { titleOf } from "../../shared/store.ts"
import { DeleteStore } from "../components/DeleteDialogs.tsx"
import { storesAtom } from "../data/atoms.ts"
import { lookOf } from "../model/look.ts"
import { addRoute, createRoute, settingsRoute, storeRoute } from "../routes.ts"

const StoreCard = ({
  entry,
  onDelete,
}: {
  readonly entry: StoreEntry
  readonly onDelete: () => void
}) => {
  const t = useT(StoresMessages)
  const { document, issues, name, count } = entry
  const title = titleOf(name, document)
  const look = lookOf(document)
  const actions = t("list.actions", { name: title })
  return (
    <li>
      <Card interactive padding="none" className="h-full">
        <div className="flex items-start gap-3 p-4">
          <KindIcon icon={look.icon} tint={look.tint} size={36} label={t("store.kind")} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="text-body font-semibold text-primary">
              <a
                href={hrefOf(storeRoute(name))}
                className="block truncate after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-focus"
              >
                {title}
              </a>
            </h2>
            {document === null || document.description.trim() === "" ? null : (
              <p className="line-clamp-2 text-small text-secondary">{document.description}</p>
            )}
            {issues.length === 0 ? null : (
              <IssueList
                issues={issues.map((one, at) => <TextView key={at} text={issueText(one)} />)}
              />
            )}
            <p className="text-caption text-tertiary tabular-nums">
              {t("store.count", { n: count })}
            </p>
          </div>
          <span className="relative z-10 -mt-1 -mr-1.5">
            <Menu
              aria-label={actions}
              align="end"
              trigger={<IconButton icon={EllipsisVertical} label={actions} />}
              items={[
                ...(document === null
                  ? []
                  : [
                      ...(issues.length > 0
                        ? []
                        : [
                            {
                              key: "add",
                              label: t("item.add"),
                              icon: Plus,
                              href: hrefOf(addRoute(name)),
                            },
                          ]),
                      {
                        key: "settings",
                        label: t("store.customize"),
                        icon: SlidersHorizontal,
                        href: hrefOf(settingsRoute(name)),
                      },
                      { type: "separator" as const, key: "last" },
                    ]),
                {
                  key: "delete",
                  label: t("delete.confirm"),
                  icon: Trash2,
                  tone: "danger" as const,
                  onSelect: onDelete,
                },
              ]}
            />
          </span>
        </div>
      </Card>
    </li>
  )
}

/** `/p/stores`: every store of mine. */
export const ListPage = () => {
  const t = useT(StoresMessages)
  const state = useAtomValue(storesAtom)
  const [deleting, setDeleting] = useState<StoreEntry | null>(null)
  usePageContext({
    owner: StoresPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("stores") },
  })
  const create = (
    <Button variant="primary" icon={Plus} href={hrefOf(createRoute())}>
      {t("list.create")}
    </Button>
  )
  return (
    <Page
      header={
        <PageHeader
          title={t("list.title")}
          documentTitle={t("list.title")}
          description={t("list.about")}
          actions={create}
        />
      }
    >
      <AsyncContent
        state={loadableOf(state)}
        skeleton={<ListSkeleton rows={4} />}
        errorTitle={t("list.error")}
        isEmpty={(stores) => stores.length === 0}
        empty={
          <EmptyState
            size="section"
            framed
            icon={Database}
            title={t("list.empty")}
            description={t("list.emptyHelp")}
            primary={create}
          />
        }
      >
        {(stores) => (
          <ul aria-label={t("list.title")} className="grid gap-3 @2xl:grid-cols-2">
            {stores
              .toSorted((a, b) =>
                titleOf(a.name, a.document).localeCompare(titleOf(b.name, b.document)),
              )
              .map((entry) => (
                <StoreCard key={entry.name} entry={entry} onDelete={() => setDeleting(entry)} />
              ))}
          </ul>
        )}
      </AsyncContent>
      <DeleteStore entry={deleting} onClose={() => setDeleting(null)} />
    </Page>
  )
}
