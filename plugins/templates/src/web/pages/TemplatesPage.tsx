import { pageField, subjectKey, type Text } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  IconButton,
  ListSkeleton,
  Menu,
  Page,
  PageHeader,
  RelativeTime,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  DraftsSection,
  failureTextOf,
  hrefOf,
  loadableOf,
  SchemaFitBadge,
  useHost,
  useLaunch,
  usePageContext,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Copy,
  EllipsisVertical,
  FileTerminal,
  FileText,
  LayoutTemplate,
  PenLine,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react"
import { useState } from "react"
import { TemplatesMessages } from "../../messages.ts"
import { EXAMPLES } from "../../shared/examples.ts"
import {
  isForm,
  isMarkdown,
  TEMPLATE_KIND,
  type TemplateInfo,
  titleOf,
} from "../../shared/template.ts"
import { useDraftsBeingWritten } from "../components/Author.tsx"
import {
  CreateDialog,
  NewTemplateMenu,
  type Start,
  useNewTemplate,
} from "../components/NewTemplate.tsx"
import { StateBadge } from "../components/StateBadge.tsx"
import {
  deleteTemplateAtom,
  discardDraftAtom,
  draftsAtom,
  PLUGIN_ID,
  templatesAtom,
} from "../data/atoms.ts"
import { draftRoute, templateRoute } from "../routes.ts"

/** One of my templates: what it shows, where it stands, what it reads. */
const TemplateCard = ({
  info,
  onDuplicate,
  onDelete,
}: {
  readonly info: TemplateInfo
  readonly onDuplicate: () => void
  readonly onDelete: () => void
}) => {
  const t = useT(TemplatesMessages)
  const title = useText()(titleOf(info.name, info.file))
  const launch = useLaunch()
  const { file } = info
  const markdown = file !== null && isMarkdown(file)
  const Icon = markdown ? FileText : LayoutTemplate
  return (
    <li className="min-w-0">
      <Card interactive padding="none" className="h-full">
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-tint-violet text-tint-violet-fg">
              <Icon aria-hidden className="size-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-body font-semibold text-primary">
                {/* The whole card opens it: its link covers it, under its menu. */}
                <a
                  href={hrefOf(templateRoute(info.name))}
                  aria-label={t("card.open", { name: title })}
                  className="block truncate after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-focus"
                >
                  {title}
                </a>
              </h2>
              <p className="truncate font-mono text-mono-sm text-tertiary">{info.name}</p>
            </div>
            <span className="relative z-10 -mt-1 -mr-1.5">
              <Menu
                aria-label={t("card.actions", { name: title })}
                align="end"
                trigger={
                  <IconButton icon={EllipsisVertical} label={t("card.actions", { name: title })} />
                }
                items={[
                  {
                    key: "edit",
                    label: t("card.edit"),
                    icon: PenLine,
                    href: hrefOf(templateRoute(info.name)),
                  },
                  {
                    key: "claude",
                    label: t("card.editWithClaude"),
                    icon: Sparkles,
                    href: hrefOf(templateRoute(info.name, true)),
                  },
                  {
                    key: "duplicate",
                    label: t("card.duplicate"),
                    icon: Copy,
                    onSelect: onDuplicate,
                  },
                  { type: "separator", key: "last" },
                  {
                    key: "delete",
                    label: t("card.delete"),
                    icon: Trash2,
                    tone: "danger",
                    onSelect: onDelete,
                  },
                ]}
              />
            </span>
          </div>
          <p className="line-clamp-2 min-h-10 text-small text-secondary">
            {file === null
              ? t("card.unreadable")
              : file.description.trim() || t("card.noDescription")}
          </p>
          <ul className="mt-auto flex flex-wrap gap-x-3 gap-y-1 text-caption text-tertiary">
            {markdown ? (
              <li className="flex items-center gap-1">
                <FileText aria-hidden className="size-3.5 shrink-0" />
                {t("card.markdown")}
              </li>
            ) : null}
            {markdown && file.data === undefined ? null : (
              <li className="flex min-w-0 items-center gap-1">
                {file?.data === undefined ? (
                  <Sparkles aria-hidden className="size-3.5 shrink-0" />
                ) : (
                  <FileTerminal aria-hidden className="size-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {file?.data === undefined
                    ? t(file !== null && isForm(file) ? "card.form" : "card.fromClaude")
                    : t("card.fromScript", { script: file.data.script })}
                </span>
              </li>
            )}
            <li className="flex items-center gap-1">
              <SlidersHorizontal aria-hidden className="size-3.5 shrink-0" />
              {t("card.inputs", { count: file?.inputs.length ?? 0 })}
            </li>
          </ul>
        </div>
        <div className="flex min-h-10 items-center gap-2 border-t border-subtle px-4 py-2">
          <span className="relative z-10">
            <StateBadge state={info.state} />
          </span>
          <SchemaFitBadge holder={subjectKey({ kind: TEMPLATE_KIND, name: info.name })} />
          {info.compiledAt === null ? null : (
            <span className="truncate text-caption text-tertiary">
              {t("card.compiledAt")} <RelativeTime at={info.compiledAt} />
            </span>
          )}
          {info.state === "problems" ? null : (
            <span className="relative z-10 ml-auto">
              <Button
                size="sm"
                aria-label={t("card.launchOf", { name: title })}
                onClick={() =>
                  launch({ targets: [], subject: { kind: TEMPLATE_KIND, name: info.name } })
                }
              >
                {t("card.launch")}
              </Button>
            </span>
          )}
        </div>
      </Card>
    </li>
  )
}

/** What a new template may start from, one card each. */
const Examples = ({ onStart }: { readonly onStart: (start: Start) => void }) => {
  const t = useT(TemplatesMessages)
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-heading text-primary">{t("page.examples")}</h2>
      <ul className="grid gap-3 @3xl:grid-cols-3">
        {EXAMPLES.map((one) => (
          <li key={one.id}>
            <button
              type="button"
              onClick={() => onStart({ example: one.id })}
              className="flex h-full w-full flex-col gap-1 rounded-xl border border-dashed border-default bg-surface p-4 text-left hover:border-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
            >
              <span className="text-body font-medium text-primary">
                <TextView text={one.label} />
              </span>
              <span className="text-small text-secondary">
                <TextView text={one.detail} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** `/p/templates`: my drafts, my templates and where each stands, and what to start from. */
export const TemplatesPage = () => {
  const t = useT(TemplatesMessages)
  const text = useText()
  const host = useHost()
  const templates = useAtomValue(templatesAtom)
  const drafts = useAtomValue(draftsAtom)
  const writing = useDraftsBeingWritten()
  const discard = useAtomSet(discardDraftAtom, { mode: "promiseExit" })
  const remove = useAtomSet(deleteTemplateAtom, { mode: "promiseExit" })
  const start = useNewTemplate()
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<TemplateInfo | null>(null)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("templates") },
  })
  const failed = (title: Text, exit: Exit.Exit<unknown, unknown>) => {
    const body = failureTextOf(exit)
    host.toast({ tone: "danger", title, ...(body === null ? {} : { body }) })
  }
  const originOf = (origin: string): string | null => {
    const [kind, name = ""] = origin.split(":")
    const example = EXAMPLES.find((one) => one.id === name)
    if (kind === "template") return t("draft.fromTemplate", { name })
    return example === undefined ? null : t("draft.fromExample", { name: text(example.label) })
  }

  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={<NewTemplateMenu onCreateWithClaude={() => setCreating(true)} />}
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
          icon={LayoutTemplate}
          originOf={originOf}
          onDiscard={async (id) => {
            const exit = await discard({ payload: { id } })
            if (Exit.isFailure(exit)) failed(TemplatesMessages.text("draft.discardFailed"), exit)
          }}
          testId="template-drafts"
        />
        <AsyncContent
          state={loadableOf(templates)}
          skeleton={<ListSkeleton rows={4} />}
          errorTitle={t("page.error")}
        >
          {(all) =>
            all.length === 0 ? (
              <EmptyState
                size="section"
                framed
                icon={LayoutTemplate}
                title={t("empty.title")}
                description={t("empty.description")}
                primary={
                  <Button variant="primary" icon={Sparkles} onClick={() => setCreating(true)}>
                    {t("new.withClaude")}
                  </Button>
                }
                secondary={
                  <Button variant="secondary" onClick={() => void start({ blank: "view" })}>
                    {t("new.blankView")}
                  </Button>
                }
              />
            ) : (
              <ul
                aria-label={t("page.title")}
                className="grid gap-4 @xl:grid-cols-2 @4xl:grid-cols-3"
              >
                {all.map((info) => (
                  <TemplateCard
                    key={info.name}
                    info={info}
                    onDuplicate={() => void start({ from: info.name })}
                    onDelete={() => setDeleting(info)}
                  />
                ))}
              </ul>
            )
          }
        </AsyncContent>
        <Examples onStart={(one) => void start(one)} />
      </div>
      {creating ? <CreateDialog onClose={() => setCreating(false)} /> : null}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => (open ? undefined : setDeleting(null))}
        tone="danger"
        title={t("delete.title", {
          name: deleting === null ? "" : text(titleOf(deleting.name, deleting.file)),
        })}
        body={t("delete.body", { name: deleting?.name ?? "" })}
        confirmLabel={t("delete.confirm")}
        describeError={(error) =>
          Cause.isCause(error) ? <TextView text={causeTextOf(error)} /> : t("delete.failed")
        }
        onConfirm={async () => {
          if (deleting === null) return
          const exit = await remove({ payload: { name: deleting.name } })
          if (Exit.isFailure(exit)) throw exit.cause
        }}
      />
    </Page>
  )
}
