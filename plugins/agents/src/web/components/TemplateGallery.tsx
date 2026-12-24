import type { TargetKindInfo } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, EmptyState, ErrorState, ListSkeleton } from "@daive/sdk/ui"
import { catalogAtom, causeTextOf, hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Bot, LayoutTemplate } from "lucide-react"
import { AgentMessages } from "../../messages.ts"
import { DEFAULT_AUTONOMY } from "../../shared/document.ts"
import { type AgentTemplate, availableTemplates } from "../../shared/templates.ts"
import { newRoute } from "../routes.ts"
import { useAutonomyLabel, useKindIcon, useKindLabel } from "./labels.ts"

/** The dot of a stage's tone, beside its words: a failing pipeline never reads as success. */
const DOT = {
  ok: "bg-success-dot",
  warn: "bg-waiting-dot",
  danger: "bg-danger-dot",
  neutral: "bg-neutral-dot",
} as const

const TemplateCard = ({
  template,
  kinds,
}: {
  readonly template: AgentTemplate
  readonly kinds: ReadonlyArray<TargetKindInfo>
}) => {
  const t = useT(AgentMessages)
  const text = useText()
  const kindLabel = useKindLabel(kinds)
  const autonomy = useAutonomyLabel()
  const iconOf = useKindIcon()
  const stagesOf = (kind: string) => kinds.find((one) => one.kind === kind)?.stages ?? []
  const recommended = template.document.bindings.flatMap((binding) =>
    (binding.recommendAt ?? []).map((stage) => {
      const info = stagesOf(binding.kind).find((one) => one.id === stage)
      return {
        key: `${binding.kind}:${stage}`,
        label: info === undefined ? stage : text(info.label),
        tone: info?.tone ?? "neutral",
      }
    }),
  )
  const title = text(template.label)
  return (
    <article
      data-testid={`template-${template.id}`}
      className="flex h-full flex-col gap-3 rounded-xl border border-default bg-raised p-4 shadow-xs transition-colors hover:border-tint-violet-line"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-tint-violet text-tint-violet-fg">
          <Bot aria-hidden className="size-4.5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h3 className="text-[15px] font-semibold text-primary">{title}</h3>
          <p className="text-small text-secondary">{text(template.description)}</p>
        </div>
      </div>
      <dl className="flex flex-col gap-2 text-small">
        <div className="flex flex-wrap items-center gap-1.5">
          <dt className="text-tertiary">{t("templates.appliesTo")}</dt>
          {template.kinds.map((kind) => {
            const Icon = iconOf(kind)
            return (
              <dd
                key={kind}
                className="inline-flex items-center gap-1 rounded-md bg-sunken px-1.5 py-0.5 text-[11px] font-medium text-secondary"
              >
                <Icon aria-hidden className="size-3" />
                {kindLabel(kind)}
              </dd>
            )
          })}
        </div>
        {recommended.length === 0 ? null : (
          <div className="flex flex-wrap items-center gap-1.5">
            <dt className="text-tertiary">{t("templates.recommendedAt")}</dt>
            {recommended.map((one) => (
              <dd
                key={one.key}
                className="inline-flex items-center gap-1.5 rounded-md bg-field px-1.5 py-0.5 text-[11px] text-primary ring-1 ring-default ring-inset"
              >
                <span aria-hidden className={`size-1.5 rounded-full ${DOT[one.tone]}`} />
                {one.label}
              </dd>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <dt className="text-tertiary">{t("section.autonomy")}</dt>
          <dd className="text-primary">
            {autonomy(template.document.autonomy ?? DEFAULT_AUTONOMY)}
          </dd>
        </div>
      </dl>
      <div className="mt-auto flex justify-end pt-1">
        <Button
          variant="secondary"
          size="sm"
          href={hrefOf(newRoute({ template: template.id }))}
          aria-label={`${t("templates.use")} · ${title}`}
        >
          {t("templates.use")}
        </Button>
      </div>
    </article>
  )
}

/**
 * The templates this project can use, as a grid of cards (3 columns from 1280 px, 2 from 768 px,
 * 1 below). A template whose kind of target or whose tools no listed plugin brings is not offered:
 * an agent made from it would start with a problem.
 */
export const TemplateGallery = () => {
  const t = useT(AgentMessages)
  const catalog = useAtomValue(catalogAtom)
  if (AsyncResult.isInitial(catalog)) {
    return (
      <div role="status" aria-label={t("templates.gallery")}>
        <ListSkeleton rows={3} />
      </div>
    )
  }
  if (!AsyncResult.isSuccess(catalog)) {
    return (
      <ErrorState
        size="section"
        title={t("templates.errorTitle")}
        message={
          AsyncResult.isFailure(catalog) ? <TextView text={causeTextOf(catalog.cause)} /> : null
        }
      />
    )
  }
  const kinds = catalog.value.targetKinds
  const templates = availableTemplates(
    kinds.map((one) => one.kind),
    catalog.value.tools.filter((one) => one.offered).map((one) => one.id),
  )
  if (templates.length === 0) {
    return (
      <EmptyState
        size="section"
        framed
        icon={LayoutTemplate}
        title={t("templates.none")}
        description={t("templates.noneDescription")}
        primary={
          <Button variant="secondary" href={hrefOf(newRoute())}>
            {t("page.new")}
          </Button>
        }
      />
    )
  }
  return (
    <ul
      aria-label={t("templates.gallery")}
      className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3"
    >
      {templates.map((template) => (
        <li key={template.id}>
          <TemplateCard template={template} kinds={kinds} />
        </li>
      ))}
    </ul>
  )
}
