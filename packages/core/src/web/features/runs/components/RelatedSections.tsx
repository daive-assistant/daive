import type { RelatedSection, TargetKindInfo, TargetSummary } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Badge, Button, Card, ErrorState, Section, SkeletonRow } from "@daive/sdk/ui"
import {
  catalogValueAtom,
  causeTextOf,
  hrefOf,
  pluginRoute,
  useSlots,
  useTargetLooks,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ActionsMenu, NextStepButton } from "../../catalog/index.ts"
import { relatedTargetsAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { stageOf, stageToneOf } from "../model/runsModel.ts"
import { ActivityBadge } from "./ActivityBadge.tsx"

/** One target of a workspace: its reference and title, its stage in words, what runs, its actions. */
const TargetRow = ({
  target,
  kind,
}: {
  readonly target: TargetSummary
  readonly kind: TargetKindInfo | undefined
}) => {
  const href = target.href === null ? target.url : hrefOf(target.href)
  const stage = stageOf(target.stages, kind?.stages)
  return (
    <li className="relative flex min-w-0 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-hover">
      <span className="shrink-0 font-mono text-mono-sm text-secondary">{target.label}</span>
      {href === null ? (
        <span className="min-w-0 flex-1 truncate text-body text-primary">{target.title}</span>
      ) : (
        <a
          href={href}
          {...(target.href === null ? { target: "_blank", rel: "noreferrer noopener" } : {})}
          className="min-w-0 flex-1 truncate text-body text-primary after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline focus-visible:outline-hidden"
        >
          {target.title}
        </a>
      )}
      <div className="relative z-[1] flex shrink-0 items-center gap-1.5">
        {stage === null ? null : (
          <Badge tone={stageToneOf(stage.tone)}>
            <TextView text={stage.label} />
          </Badge>
        )}
        <ActivityBadge target={target.ref} />
        <NextStepButton target={target.ref} />
        <ActionsMenu targets={[target.ref]} align="end" />
      </div>
    </li>
  )
}

/** The targets of one kind linked to the workspace, with "See all" to its plugin's list. */
const RelatedKind = ({ section }: { readonly section: RelatedSection }) => {
  const t = useT(RunsWebMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const { navigation } = useSlots()
  const looks = useTargetLooks()
  const kind = catalog?.targetKinds.find((one) => one.kind === section.kind)
  const look = looks.get(section.kind)
  const Icon = look?.value.icon
  // "See all": the plugin's list narrowed to these targets when its look says how, else the page
  // of its first entry of the sidebar.
  const entry =
    kind === undefined ? undefined : navigation.find((one) => one.plugin === kind.plugin)
  const narrowed =
    kind === undefined || look === undefined || look.plugin !== kind.plugin
      ? null
      : (look.value.listPath?.(section.targets) ?? null)
  const allPath = narrowed ?? entry?.value.path
  const title = text(section.title)
  return (
    <Section
      title={
        Icon === undefined ? (
          title
        ) : (
          <span className="flex items-center gap-2">
            <Icon aria-hidden className="size-4 shrink-0 text-secondary" />
            {title}
          </span>
        )
      }
      count={section.targets.length}
      actions={
        kind === undefined || allPath === undefined ? undefined : (
          <Button size="sm" variant="ghost" href={hrefOf(pluginRoute(kind.plugin, allPath))}>
            {t("seeAllOfKind")}
          </Button>
        )
      }
    >
      <Card padding="none" className="overflow-hidden">
        <ul aria-label={title} className="flex flex-col divide-y divide-subtle">
          {section.targets.map((target) => (
            <TargetRow key={`${target.ref.kind}:${target.ref.id}`} target={target} kind={kind} />
          ))}
        </ul>
      </Card>
    </Section>
  )
}

/**
 * The targets linked to a workspace, on its page (`WatchRelatedTargets`): one section per kind of
 * target, each row with its stage, what runs on it, its next step and its actions. A kind with
 * none shows nothing; so does a project with no plugin that links targets to workspaces.
 */
export const RelatedSections = ({ workspace }: { readonly workspace: string }) => {
  const t = useT(RunsWebMessages)
  const related = useAtomValue(relatedTargetsAtom(workspace))
  if (AsyncResult.isInitial(related)) return <SkeletonRow />
  if (AsyncResult.isFailure(related)) {
    return (
      <ErrorState
        size="section"
        title={t("relatedFailed")}
        message={<TextView text={causeTextOf(related.cause)} />}
      />
    )
  }
  return (
    <>
      {related.value
        .filter((section) => section.targets.length > 0)
        .map((section) => (
          <RelatedKind key={section.kind} section={section} />
        ))}
    </>
  )
}
