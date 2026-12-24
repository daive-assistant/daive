import { isForm } from "@daive/plugin-templates/shared"
import { issueText, pageField, type TargetKindInfo } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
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
import {
  catalogValueAtom,
  causeTextOf,
  DraftsSection,
  failureTextOf,
  hrefOf,
  loadableOf,
  useHost,
  usePageContext,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  EllipsisVertical,
  PanelsTopLeft,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { PagesMessages } from "../../messages.ts"
import { titleOf } from "../../shared/page.ts"
import { PagesPlugin } from "../../shared/plugin.ts"
import type { PageEntry } from "../../shared/rpcs.ts"
import { useDraftsBeingWritten } from "../components/Author.tsx"
import { DeletePage } from "../components/DeletePage.tsx"
import { useEditWithClaude } from "../components/useEditWithClaude.ts"
import { discardDraftAtom, draftsAtom, pagesAtom } from "../data/atoms.ts"
import { lookOf } from "../model/look.ts"
import { createRoute, draftRoute, pageRoute, settingsRoute } from "../routes.ts"

const Row = ({
  entry,
  kind,
  onEdit,
  onDelete,
}: {
  readonly entry: PageEntry
  readonly kind: TargetKindInfo | undefined
  readonly onEdit: () => void
  readonly onDelete: () => void
}) => {
  const t = useT(PagesMessages)
  const text = useText()
  const { document, issues, name } = entry
  const title = titleOf(name, document)
  const look = lookOf(document)
  const target = document?.target
  const view = entry.view?.file ?? null
  return (
    <li>
      <Card interactive padding="none">
        <div className="flex items-start gap-3 p-4">
          <KindIcon icon={look.icon} tint={look.tint} size={36} label={t("page.kind")} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h3 className="text-body font-semibold text-primary">
              <a
                href={hrefOf(pageRoute(name))}
                className="block truncate after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-focus"
              >
                {title}
              </a>
            </h3>
            {document === null || document.description.trim() === "" ? null : (
              <p className="line-clamp-2 text-small text-secondary">{document.description}</p>
            )}
            {issues.length === 0 ? null : (
              <IssueList
                issues={issues.map((one, at) => <TextView key={at} text={issueText(one)} />)}
              />
            )}
            <p className="flex flex-wrap gap-x-3 text-caption text-tertiary">
              {target === undefined ? null : (
                <span>
                  {t("list.on", { kind: kind === undefined ? target : text(kind.label) })}
                </span>
              )}
              {view === null ? null : <span>{t(isForm(view) ? "list.form" : "list.view")}</span>}
              {document?.script === undefined ? null : (
                <span>{t("list.script", { name: document.script })}</span>
              )}
            </p>
          </div>
          <span className="relative z-10 -mt-1 -mr-1.5">
            <Menu
              aria-label={t("list.actions", { name: title })}
              align="end"
              trigger={
                <IconButton icon={EllipsisVertical} label={t("list.actions", { name: title })} />
              }
              items={[
                ...(document === null
                  ? []
                  : [
                      {
                        key: "claude",
                        label: t("edit.withClaude"),
                        icon: Sparkles,
                        onSelect: onEdit,
                      },
                      {
                        key: "settings",
                        label: t("edit.settings"),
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

/** `/p/pages`: every page of mine, those of the menu, those of a target, and my drafts. */
export const ListPage = () => {
  const t = useT(PagesMessages)
  const host = useHost()
  const state = useAtomValue(pagesAtom)
  const drafts = useAtomValue(draftsAtom)
  const kinds = useAtomValue(catalogValueAtom)?.targetKinds ?? []
  const writing = useDraftsBeingWritten()
  const discard = useAtomSet(discardDraftAtom, { mode: "promiseExit" })
  const { edit } = useEditWithClaude()
  const [deleting, setDeleting] = useState<PageEntry | null>(null)
  usePageContext({
    owner: PagesPlugin.id,
    kind: "page",
    fields: { page: pageField.technical("pages") },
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
      <div className="flex flex-col gap-8">
        <DraftsSection
          drafts={AsyncResult.isSuccess(drafts) ? drafts.value : []}
          loading={AsyncResult.isInitial(drafts)}
          failure={
            AsyncResult.isFailure(drafts) ? (
              <TextView text={causeTextOf(drafts.cause)} />
            ) : undefined
          }
          writing={(id) => writing.has(id)}
          routeOf={(id) => draftRoute(id)}
          icon={PanelsTopLeft}
          originOf={(origin) =>
            origin.startsWith("page:") ? t("draft.of", { name: origin.slice(5) }) : null
          }
          onDiscard={async (id) => {
            const exit = await discard({ payload: { id } })
            if (Exit.isSuccess(exit)) return
            const body = failureTextOf(exit)
            host.toast({
              tone: "danger",
              title: PagesMessages.text("draft.discardFailed"),
              ...(body === null ? {} : { body }),
            })
          }}
          testId="page-drafts"
        />
        <AsyncContent
          state={loadableOf(state)}
          skeleton={<ListSkeleton rows={4} />}
          errorTitle={t("list.error")}
        >
          {({ pages }) => {
            if (pages.length === 0) {
              return (
                <EmptyState
                  size="section"
                  framed
                  icon={PanelsTopLeft}
                  title={t("list.empty")}
                  description={t("list.emptyHelp")}
                  primary={create}
                  secondary={<Button href={hrefOf(createRoute(true))}>{t("create.byHand")}</Button>}
                />
              )
            }
            const groups = [
              {
                title: t("list.menu"),
                pages: pages.filter((one) => one.document?.target === undefined),
              },
              {
                title: t("list.targets"),
                pages: pages.filter((one) => one.document?.target !== undefined),
              },
            ]
            return groups
              .filter((one) => one.pages.length > 0)
              .map((group) => (
                <section key={group.title} className="mb-8 flex flex-col gap-3 last:mb-0">
                  <h2 className="text-heading text-primary">{group.title}</h2>
                  <ul aria-label={group.title} className="grid gap-3 @2xl:grid-cols-2">
                    {group.pages.map((entry) => (
                      <Row
                        key={entry.name}
                        entry={entry}
                        kind={kinds.find((one) => one.kind === entry.document?.target)}
                        onEdit={() => void edit(entry.name)}
                        onDelete={() => setDeleting(entry)}
                      />
                    ))}
                  </ul>
                </section>
              ))
          }}
        </AsyncContent>
      </div>
      <DeletePage entry={deleting} onClose={() => setDeleting(null)} />
    </Page>
  )
}
