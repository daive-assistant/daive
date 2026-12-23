import type { TargetKindInfo } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { PreviewCard, Step, Steps, Tagline } from "@daive/sdk/ui"
import { FileText, Rocket } from "lucide-react"
import { AgentMessages } from "../../../messages.ts"
import type { AgentDocument } from "../../../shared/document.ts"
import { type Draft, isDirty, type StepId } from "../../model/editor.ts"
import { launchSummaryOf } from "../../model/preview.ts"
import { useEffortTag, useKindLabel, useModelLabel } from "../labels.ts"

/** The model a session runs on, and its effort. */
const useModelTags = () => {
  const t = useT(AgentMessages)
  const modelLabel = useModelLabel()
  const effortTag = useEffortTag()
  return (document: AgentDocument): ReadonlyArray<string> => {
    const { model, effort } = launchSummaryOf(document)
    return [
      document.model === ""
        ? t("model.other")
        : model === null
          ? t("tag.defaultModel")
          : modelLabel(model),
      ...(effort === null ? [] : [effortTag(effort)]),
    ]
  }
}

/** The taglines of a session: autonomy, model, effort, turns, operations, effects. */
export const useTaglines = () => {
  const t = useT(AgentMessages)
  const modelTags = useModelTags()
  return (document: AgentDocument, options: { readonly verdict?: boolean } = {}) => {
    const summary = launchSummaryOf(document)
    return [
      t(`tag.${summary.autonomy}`),
      ...modelTags(document),
      ...(summary.turns === null ? [] : [t("tag.turns", { count: summary.turns })]),
      ...(summary.tools.length === 0 ? [] : [t("tag.operations", { count: summary.tools.length })]),
      t(`tag.${summary.effects}`),
      ...(options.verdict === true ? [t("tag.verdict")] : []),
    ]
  }
}

/** "Where": the placement of a run in words, then whose workspace it is. */
export const useWhereWords = () => {
  const t = useT(AgentMessages)
  const placementWords = (document: AgentDocument): string => {
    const { placement } = launchSummaryOf(document)
    switch (placement._tag) {
      case "Here":
      // An agent always works in a workspace: its file saying otherwise is a problem, said as one.
      case "NoWorkspace":
        return t("launch.whereHere")
      case "TargetBranch":
        return t("launch.whereTargetBranch")
      case "Isolated":
        return placement.name === undefined
          ? t("launch.whereIsolatedAgent")
          : t("launch.whereIsolated", { name: `{{ ${placement.name} }}` })
    }
  }
  return (document: AgentDocument): string =>
    `${placementWords(document)} ${
      launchSummaryOf(document).onTarget ? t("launch.workspaceTarget") : t("launch.workspacePicked")
    }`
}

/** The inputs of a launch in words: the kinds that fill some, then those to type. */
const useInputWords = (kinds: ReadonlyArray<TargetKindInfo>) => {
  const t = useT(AgentMessages)
  const kindLabel = useKindLabel(kinds)
  return (document: AgentDocument): string => {
    const { inputs, from, typed } = launchSummaryOf(document)
    if (inputs === 0) return t("launch.noInputs")
    return [
      ...(from.length === 0
        ? []
        : [t("launch.from", { kinds: from.map((kind) => kindLabel(kind)).join(", ") })]),
      typed.length === 0
        ? t("launch.allFilled")
        : t("launch.typed", { names: typed.map((name) => `{{ ${name} }}`).join(", ") }),
    ].join(" ")
  }
}

/** Its result in words: a verdict, and the fields it gives back. */
const useResultWords = () => {
  const t = useT(AgentMessages)
  return (document: AgentDocument): string => {
    const { outputs } = launchSummaryOf(document)
    return outputs === 0
      ? t("launch.verdict")
      : `${t("launch.verdict")} ${t("launch.fields", { count: outputs })}`
  }
}

/** What each step of the editor holds, in a few words, for the recap of the last one. */
export const useStepSummaries = (kinds: ReadonlyArray<TargetKindInfo>) => {
  const t = useT(AgentMessages)
  const inputs = useInputWords(kinds)
  const where = useWhereWords()
  const result = useResultWords()
  const modelTags = useModelTags()
  return (document: AgentDocument): Readonly<Partial<Record<StepId, string>>> => {
    const { autonomy, effects, turns, tools, inputs: asked } = launchSummaryOf(document)
    const listed = (parts: ReadonlyArray<string>) => {
      const line = parts.filter((part) => part.trim() !== "").join(" · ")
      return `${line.slice(0, 1).toUpperCase()}${line.slice(1)}`
    }
    return {
      identity: listed([document.label, document.description]),
      launch: asked === 0 ? where(document) : `${inputs(document)} ${where(document)}`,
      instructions: document.instructions.trim().slice(0, EXCERPT),
      result: result(document),
      session: listed(modelTags(document)),
      rights: listed([
        t(`tag.${autonomy}`),
        t(`tag.${effects}`),
        ...(turns === null ? [] : [t("tag.turns", { count: turns })]),
        ...(tools.length === 0 ? [] : [t("tag.operations", { count: tools.length })]),
      ]),
    }
  }
}

/** Of the instructions, the two lines a recap shows are cut from no more than this. */
const EXCERPT = 300

/** "At launch": the four steps of a launch, muted while empty. */
export const LaunchPreview = ({
  document,
  kinds,
}: {
  readonly document: AgentDocument
  readonly kinds: ReadonlyArray<TargetKindInfo>
}) => {
  const t = useT(AgentMessages)
  const inputs = useInputWords(kinds)
  const taglines = useTaglines()
  const where = useWhereWords()
  const result = useResultWords()
  const summary = launchSummaryOf(document)
  return (
    <PreviewCard title={t("launch.title")} icon={Rocket}>
      <Steps>
        <Step number={1} title={t("section.inputs")} muted={summary.inputs === 0}>
          {inputs(document)}
        </Step>
        <Step
          number={2}
          title={t("launch.where")}
          muted={document.bindings.length === 0 && document.placement === undefined}
        >
          {where(document)}
        </Step>
        <Step number={3} title={t("launch.session")} muted={!summary.ready}>
          <span className="mt-1 flex flex-wrap gap-1">
            {taglines(document).map((tag) => (
              <Tagline key={tag}>{tag}</Tagline>
            ))}
          </span>
        </Step>
        <Step number={4} title={t("section.result")} muted={!summary.ready}>
          {result(document)}
        </Step>
      </Steps>
    </PreviewCard>
  )
}

/** "File": where saving writes, and how it changes it. Its state in a word, never a color alone. */
export const FilePreview = ({ draft }: { readonly draft: Draft }) => {
  const t = useT(AgentMessages)
  const name = draft.document.name.trim()
  const status = draft.previous === null ? "created" : isDirty(draft) ? "changed" : "unchanged"
  const renamed = draft.previous !== null && draft.previous !== draft.document.name
  const pill =
    status === "created"
      ? "bg-success-soft text-success"
      : status === "changed"
        ? "bg-waiting-soft text-waiting"
        : "bg-sunken text-secondary"
  return (
    <section className="rounded-2xl border border-default bg-raised p-4 shadow-xs">
      <h3 className="text-heading font-semibold text-primary">{t("details.file")}</h3>
      <p className="mt-1 font-mono text-[11px] text-tertiary">agents/</p>
      {name === "" ? (
        <p className="mt-2 text-small text-tertiary">{t("file.unnamed")}</p>
      ) : (
        <div className="mt-2 flex items-start gap-2">
          <FileText aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
          <span className="min-w-0 flex-1 font-mono text-[12px] break-all text-primary">{`${name}.json`}</span>
          <span className={`shrink-0 rounded-md px-1.5 text-[11px] ${pill}`}>
            {t(`file.${status}`)}
          </span>
        </div>
      )}
      {renamed ? (
        <p className="mt-1.5 text-[11px] text-waiting">
          {t("file.renamedFrom", { name: `${draft.previous}.json` })}
        </p>
      ) : null}
    </section>
  )
}
