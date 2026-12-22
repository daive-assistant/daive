import type { ActionDef, LaunchPlan } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { SkeletonText, Tagline } from "@daive/sdk/ui"
import { type ActionLook, catalogValueAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Bot, Quote } from "lucide-react"
import { useState } from "react"
import { AgentMessages } from "../../messages.ts"
import type { AgentDocument } from "../../shared/document.ts"
import { agentsAtom } from "../data/atoms.ts"
import { callableLabelOf, callablesOf } from "../model/callables.ts"
import { launchSummaryOf, readPartsOf } from "../model/preview.ts"
import { useEffortTag, useModelLabel } from "./labels.ts"

/** Lines shown before "See all". */
const FOLDED_LINES = 8

/**
 * "What will run" of an agent in the launch dialog: what Claude will read, with the dialog's
 * values put in (a value written by others quoted as untrusted, in its sentence when short; a
 * value still to fill as a quiet chip that names its field, never a red `{{ name }}`: nothing is
 * wrong yet), then the session's taglines. The inputs and the placement are the dialog's own: not
 * repeated here.
 */
export const LaunchReads = ({
  document,
  plan,
}: {
  readonly document: AgentDocument
  readonly plan: LaunchPlan
}) => {
  const t = useT(AgentMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const callables = catalog === null ? [] : callablesOf(catalog)
  const modelLabel = useModelLabel()
  const effortTag = useEffortTag()
  const [open, setOpen] = useState(false)
  const parts = readPartsOf(
    document.instructions,
    plan.inputs,
    document.inputs,
    catalog?.variables ?? [],
  )
  const lines = document.instructions.split("\n").length
  const folded = !open && lines > FOLDED_LINES
  const summary = launchSummaryOf(document)
  const labelOf = (name: string) => {
    const spec = document.inputs.find((one) => one.name === name)
    return spec === undefined ? name : text(spec.label)
  }
  const tags = [
    t(`tag.${summary.autonomy}`),
    summary.model === null ? t("tag.defaultModel") : modelLabel(summary.model),
    ...(summary.effort === null ? [] : [effortTag(summary.effort)]),
    ...(summary.turns === null ? [] : [t("tag.turns", { count: summary.turns })]),
    ...summary.tools.map((id) => callableLabelOf(callables, id, text)),
    t(`tag.${summary.effects}`),
    t("tag.verdict"),
  ]
  return (
    <div className="flex flex-col gap-2" data-testid="agent-preview">
      <p className="text-small font-medium text-primary">{t("preview.reads")}</p>
      <div className="relative">
        <div
          className={
            folded
              ? "max-h-40 overflow-hidden rounded-lg bg-sunken px-3 py-2 font-mono text-[12px] leading-5 break-words whitespace-pre-wrap text-primary"
              : "rounded-lg bg-sunken px-3 py-2 font-mono text-[12px] leading-5 break-words whitespace-pre-wrap text-primary"
          }
        >
          {parts.map((part, index) =>
            "text" in part ? (
              <span key={index}>{part.text}</span>
            ) : "missing" in part ? (
              <span
                key={index}
                className="rounded-sm border border-dashed border-strong px-1 font-sans text-[12px] text-tertiary"
              >
                {labelOf(part.missing)}
              </span>
            ) : part.trust === "own" ? (
              <span key={index} className="rounded-sm bg-tint-violet text-tint-violet-fg">
                {part.value}
              </span>
            ) : part.value.includes("\n") ? (
              // Written by others: Claude reads it fenced, as untrusted; several lines, a block.
              <span
                key={index}
                className="my-1 block rounded-md border border-warning-line bg-raised px-2 py-1"
              >
                <span className="mb-0.5 flex items-center gap-1 font-sans text-[11px] text-warning">
                  <Quote aria-hidden className="size-3" />
                  {t("targets.untrusted")}
                </span>
                {part.value}
              </span>
            ) : (
              // One line stays in the sentence, marked the same way.
              <span
                key={index}
                title={t("targets.untrusted")}
                className="rounded-sm bg-warning-soft px-0.5 text-primary ring-1 ring-warning-line ring-inset"
              >
                <Quote
                  aria-label={t("targets.untrusted")}
                  className="mr-0.5 inline size-3 align-[-1px] text-warning"
                />
                {part.value}
              </span>
            ),
          )}
        </div>
        {folded ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 rounded-b-lg bg-gradient-to-t from-sunken to-transparent"
          />
        ) : null}
      </div>
      {lines > FOLDED_LINES ? (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          className="self-start rounded-sm text-small font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-focus"
        >
          {open ? t("preview.showLess") : t("preview.showAll")}
        </button>
      ) : null}
      <div className="flex flex-wrap gap-1">
        {tags.map((tag) => (
          <Tagline key={tag}>{tag}</Tagline>
        ))}
      </div>
    </div>
  )
}

/**
 * `ActionLook.Preview` of the kind `agent`: the agent as its file says it now. While my agents
 * are read, a skeleton; a file gone or that no longer reads, a sentence (the dialog's own plan
 * says the rest).
 */
export const AgentPreview = ({
  def,
  plan,
}: {
  readonly def: ActionDef
  readonly plan: LaunchPlan
}) => {
  const t = useT(AgentMessages)
  const agents = useAtomValue(agentsAtom)
  if (AsyncResult.isInitial(agents)) return <SkeletonText lines={3} />
  if (!AsyncResult.isSuccess(agents))
    return <p className="text-small text-secondary">{t("list.errorTitle")}</p>
  const document = agents.value.find((one) => one.name === def.name)?.document ?? null
  if (document === null) return <p className="text-small text-secondary">{t("preview.missing")}</p>
  return <LaunchReads document={document} plan={plan} />
}

/**
 * How the actions of the kind `agent` look where the core draws them: a bot, and "What will run"
 * in the launch dialog. Keyed by the action kind, which is global and this plugin's to register.
 */
export const agentActionLook: ActionLook = { icon: Bot, Preview: AgentPreview }
