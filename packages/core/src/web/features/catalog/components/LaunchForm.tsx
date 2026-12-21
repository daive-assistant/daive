import {
  bindingFor,
  type CatalogSnapshot,
  issueText,
  type Launchable,
  type LaunchPlan,
  type Need,
  type ReadState,
  readKeyOf,
  type TargetSnapshot,
  type Text,
  Value,
  type Workspace,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Disclosure,
  type FieldDescriptor,
  type LucideIcon,
  SchemaFields,
  Select,
} from "@daive/sdk/ui"
import { failureTextOf, hrefOf, PluginBoundary, useActionLooks } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit, Schema } from "effect"
import { Quote, TriangleAlert } from "lucide-react"
import { type Dispatch, type ReactNode, type SetStateAction, useEffect } from "react"
import { launchReadsAtom } from "../data/catalog.ts"
import { CatalogWebMessages } from "../messages.ts"
import {
  actionDefOf,
  definitionIssuesOf,
  fieldIssuesOf,
  type MoreValue,
  moreSummaryOf,
  outsideInputsOf,
  readsToStart,
  splitMore,
  workspaceOptions,
} from "../model/launchModel.ts"
import { fieldsOf } from "./launchFields.ts"

/**
 * What a launch form shows of a plan, shared by the launch dialog and the card of a launch Claude
 * drafts in a session: the fields (each prefilled from where it comes, its read under way or
 * failed, a required one marked), the workspace to pick, what reads outside text, the kind's
 * "What will run", the problems of the definition and the needs left. What launches, and how, is
 * the caller's.
 */

const isValue = Schema.is(Value)

/** The reads of a launch, by `readKeyOf`. */
export type Reads = Readonly<Record<string, ReadState>>

/**
 * Performs the reads `plans` ask for, each once, marked pending at once until the server answers;
 * a failed call marks them failed. `plans` must change only when they do (memoized).
 */
export const useLaunchReads = (
  plans: ReadonlyArray<LaunchPlan>,
  reads: Reads,
  setReads: Dispatch<SetStateAction<Reads>>,
) => {
  const readMany = useAtomSet(launchReadsAtom, { mode: "promiseExit" })
  useEffect(() => {
    const seen = new Set<string>()
    const wanted = plans
      .flatMap((one) => readsToStart(one, reads))
      .filter((request) => {
        const key = readKeyOf(request)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    if (wanted.length === 0) return
    setReads((known) => ({
      ...known,
      ...Object.fromEntries(wanted.map((one) => [readKeyOf(one), { _tag: "Pending" } as const])),
    }))
    void readMany({ payload: { reads: wanted } }).then((exit) => {
      const failed: ReadState = {
        _tag: "Failed",
        reason: failureTextOf(exit) ?? CatalogWebMessages.text("readFailed"),
      }
      setReads((known) => ({
        ...known,
        ...(Exit.isSuccess(exit)
          ? Object.fromEntries(exit.value.map((result) => [result.key, result.state]))
          : Object.fromEntries(wanted.map((one) => [readKeyOf(one), failed]))),
      }))
    })
  }, [plans, reads, setReads, readMany])
}

/**
 * The fields of a plan on `snapshots`: each input's field, labelled by the catalog's kinds, with
 * why a value comes from the one target when it says so ("The branch of the issue that blocks it").
 */
export const launchFieldsOf = (
  launchable: Launchable,
  planned: LaunchPlan,
  snapshots: ReadonlyArray<TargetSnapshot>,
  reads: Reads,
  catalog: CatalogSnapshot,
): ReadonlyArray<FieldDescriptor> => {
  const fieldLabel = (kind: string, field: string) =>
    catalog.targetKinds.find((one) => one.kind === kind)?.fields.find((one) => one.name === field)
      ?.label ?? null
  const [onlyTarget] = snapshots.length === 1 ? snapshots : []
  const binding = onlyTarget === undefined ? undefined : bindingFor(launchable, onlyTarget.ref.kind)
  const hintOf = (input: string): Text | undefined => {
    const source = binding?.inputs?.[input]
    return source?.from === "target" && source.field !== undefined
      ? onlyTarget?.hints?.[source.field]
      : undefined
  }
  return fieldsOf(launchable, planned, snapshots, reads, fieldLabel).map((field) => {
    const hint = hintOf(field.name)
    return hint === undefined ? field : { ...field, help: hint }
  })
}

/** One line to mind, with its icon: what it acts on, what it reads. */
export const LaunchNote = ({
  children,
  icon: Icon = TriangleAlert,
}: {
  readonly children: ReactNode
  readonly icon?: LucideIcon
}) => (
  <p className="flex items-start gap-1.5 pt-1 text-small text-warning">
    <Icon aria-hidden className="mt-px size-3.5 shrink-0" />
    <span>{children}</span>
  </p>
)

/** "What will run": the kind's own preview of the action, when its plugin draws one. */
export const WhatRuns = ({
  launchable,
  plan,
  choose,
}: {
  readonly launchable: Launchable
  readonly plan: LaunchPlan
  /** What the preview chose: inputs of the launch being drafted. */
  readonly choose: (inputs: Readonly<Record<string, Value>>) => void
}) => {
  const t = useT(CatalogWebMessages)
  const look = useActionLooks().get(launchable.subject.kind)
  const Preview = look?.value.Preview
  if (look === undefined || Preview === undefined) return null
  return (
    <Disclosure title={t("whatRuns")} defaultOpen>
      <div className="pt-2" data-testid="launch-preview">
        <PluginBoundary plugin={look.plugin}>
          <Preview def={actionDefOf(launchable)} plan={plan} choose={choose} />
        </PluginBoundary>
      </div>
    </Disclosure>
  )
}

/** The workspace a plan asks me to pick (`Need.Workspace`), the linked ones first. */
export const WorkspaceNeedSelect = ({
  need,
  value,
  workspaces,
  onChange,
}: {
  readonly need: Extract<Need, { readonly _tag: "Workspace" }>
  readonly value: string | null
  readonly workspaces: ReadonlyArray<Workspace>
  readonly onChange: (workspace: string) => void
}) => {
  const t = useT(CatalogWebMessages)
  return (
    <Select<string>
      aria-label={t("workspace")}
      value={value}
      placeholder={t("need.workspace")}
      onChange={onChange}
      options={workspaceOptions(need, workspaces).map((one) => ({
        value: one.value,
        label: one.label,
        ...(one.linked ? { description: t("linked") } : {}),
      }))}
    />
  )
}

/** What `More` says folded: its values, a number formatted, joined by a dot. */
const MoreMeta = ({ values }: { readonly values: ReadonlyArray<MoreValue> }) => {
  const show = useText()
  const f = useFormatters()
  return (
    <span data-testid="launch-more-summary">
      {values.map((one) => (typeof one === "number" ? f.number(one) : show(one))).join(" · ")}
    </span>
  )
}

/**
 * The form of a launch, below where it runs: its fields (those an input marks `more` folded under
 * `More`, which says their values while folded), what the caller puts after them
 * (`between`), what reads outside text, "What will run" (`preview`), the problems of the
 * definition with a link to its editor, then the needs left (`needs`, said by the caller, which
 * knows what it says elsewhere).
 */
export const LaunchForm = ({
  launchable,
  planned,
  fields,
  values,
  onInput,
  onChoose,
  between,
  preview,
  needs,
  onLeave,
}: {
  readonly launchable: Launchable
  /** The plan the fields and the preview show. */
  readonly planned: LaunchPlan
  readonly fields: ReadonlyArray<FieldDescriptor>
  readonly values: Readonly<Record<string, Value>>
  /** An input I typed or picked. */
  readonly onInput: (name: string, value: Value) => void
  /** What the kind's preview chose (`ActionLook.Preview`'s `choose`): several inputs at once. */
  readonly onChoose: (inputs: Readonly<Record<string, Value>>) => void
  readonly between?: ReactNode
  readonly preview: boolean
  readonly needs: ReadonlyArray<Text>
  /** Leaving for the action's editor. */
  readonly onLeave?: () => void
}) => {
  const t = useT(CatalogWebMessages)
  const show = useText()
  const f = useFormatters()
  const issues = definitionIssuesOf(planned.needs)
  const outsideInputs = outsideInputsOf(planned, launchable).map(show)
  const fieldIssues = Object.fromEntries(
    Object.entries(fieldIssuesOf(planned)).map(([name, issue]) => [
      name,
      <TextView key={name} text={issue} />,
    ]),
  )
  const { shown, more } = splitMore(launchable, fields)
  const onChange = (name: string, value: unknown) => {
    if (isValue(value)) onInput(name, value)
  }
  return (
    <>
      {shown.length === 0 ? null : (
        <SchemaFields fields={shown} values={values} issues={fieldIssues} onChange={onChange} />
      )}
      {more.length === 0 ? null : (
        <Disclosure
          title={t("more")}
          meta={<MoreMeta values={moreSummaryOf(launchable, more, values)} />}
        >
          <div data-testid="launch-more">
            <SchemaFields fields={more} values={values} issues={fieldIssues} onChange={onChange} />
          </div>
        </Disclosure>
      )}
      {between}
      {planned.readsOutside ? (
        <LaunchNote icon={Quote}>
          <span data-testid="launch-reads-outside">
            {outsideInputs.length === 0
              ? t("readsOutside")
              : t("readsOutsideNote", { inputs: f.list(outsideInputs) })}
          </span>
        </LaunchNote>
      ) : null}
      {preview ? <WhatRuns launchable={launchable} plan={planned} choose={onChoose} /> : null}
      {issues.length === 0 ? null : (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-danger-line bg-danger-soft px-3 py-2.5 text-small text-danger"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="font-medium">{t("issuesTitle")}</span>
            {launchable.editor === undefined ? null : (
              <a
                href={hrefOf(launchable.editor)}
                onClick={() => onLeave?.()}
                className="shrink-0 font-medium underline underline-offset-2"
              >
                {t("openInEditor")}
              </a>
            )}
          </div>
          <ul className="flex list-disc flex-col gap-1 pl-4">
            {issues.map((issue, index) => (
              <li key={index}>
                <TextView text={issueText(issue)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {needs.length === 0 ? null : (
        <Banner tone="waiting" icon={TriangleAlert}>
          <ul className="flex flex-col gap-1">
            {needs.map((need, index) => (
              <li key={index}>
                <TextView text={need} />
              </li>
            ))}
          </ul>
        </Banner>
      )}
    </>
  )
}
