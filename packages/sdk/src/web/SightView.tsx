import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Sparkles } from "lucide-react"
import type { ReactNode } from "react"
import {
  type AloneSight,
  type CatalogSnapshot,
  isOutsideWorkspaces,
  launchableIn,
  type RuleScalar,
  type Subject,
  type Value,
  whenText,
} from "../contracts/index.ts"
import { useFormatters, useT, useText } from "../i18n/react.tsx"
import { Badge, PreviewCard, Step, Steps } from "../ui/index.ts"
import { catalogValueAtom } from "./catalog.ts"
import { useLateWords } from "./clock/LateField.tsx"
import { workspacesAtom } from "./core.ts"
import { eventKindsValueAtom } from "./events.ts"
import { useEventWords } from "./eventWords.ts"
import { useIdNames } from "./idNames.ts"
import { SdkWebMessages } from "./messages.ts"
import { hrefOf } from "./router.tsx"

/** A value in words: a text quoted, a number, yes or no, anything else as JSON. */
export const useValueWords = (): ((value: Value | RuleScalar | null) => string) => {
  const t = useT(SdkWebMessages)
  return (value) => {
    if (value === null) return t("changes.none")
    if (typeof value === "string") return t("sight.quoted", { label: value })
    if (typeof value === "boolean") return t(value ? "sight.yes" : "sight.no")
    if (typeof value === "number") return String(value)
    return JSON.stringify(value)
  }
}

/** The action `subject` in words, as the catalog says it now: its label, its kind, its page. */
export interface ActionWords {
  /** Its label; `null` when the catalog does not have it now. */
  readonly label: string | null
  readonly kind: string
  /** Where I edit it (`Launchable.editor`), when its kind has a page for it. */
  readonly editor: string | null
  /** Its digest now: `null` when the catalog does not have it. */
  readonly digest: string | null
  /** The label of each input it declares, by name. */
  readonly inputs: ReadonlyMap<string, string>
}

/** How the catalog says the action `subject` now. */
export const useActionWords = (): ((subject: Subject) => ActionWords) => {
  const text = useText()
  const catalog: CatalogSnapshot | null = useAtomValue(catalogValueAtom)
  return (subject) => {
    const launchable = catalog === null ? null : launchableIn(catalog, subject)
    const kind = catalog?.actionKinds.find((one) => one.kind === subject.kind)
    return {
      label: launchable === null ? null : text(launchable.label),
      kind: kind === undefined ? subject.kind : text(kind.label),
      editor: launchable?.editor ?? null,
      digest: launchable?.digest ?? null,
      inputs: new Map((launchable?.inputs ?? []).map((input) => [input.name, text(input.label)])),
    }
  }
}

/** When a rule that starts at a time fires: its moment in a sentence, and what it does if missed. */
const ScheduleWords = ({
  schedule,
}: {
  readonly schedule: NonNullable<AloneSight["schedule"]>
}) => {
  const t = useT(SdkWebMessages)
  const text = useText()
  const lateWords = useLateWords()
  return (
    <span className="text-primary">
      {t("sight.schedule", { when: text(whenText(schedule.when)), late: lateWords(schedule.late) })}
    </span>
  )
}

/**
 * How a rule on events paces its starts, a sentence each: how it gathers them (`RuleSpec.gather`),
 * and its own cap of a day (`RuleSpec.perDay`); none when it has neither.
 */
export const usePaceWords = (): ((
  rule: Pick<AloneSight, "gather" | "perDay">,
) => ReadonlyArray<string>) => {
  const t = useT(SdkWebMessages)
  return ({ gather, perDay }) => [
    ...(gather === undefined
      ? []
      : [t("sight.gather", { quiet: gather.quietMs, atMost: gather.atMostMs })]),
    ...(perDay === undefined ? [] : [t("sight.perDay", { count: perDay })]),
  ]
}

/** When it fires: its moment, or its events by their labels, then their conditions. */
const WhenWords = ({ sight }: { readonly sight: AloneSight }) =>
  sight.schedule === undefined ? (
    <EventWords sight={sight} />
  ) : (
    <ScheduleWords schedule={sight.schedule} />
  )

/** Its events by their labels, then their conditions, then how it paces its starts. */
const EventWords = ({ sight }: { readonly sight: AloneSight }) => {
  const t = useT(SdkWebMessages)
  const f = useFormatters()
  const kinds = useAtomValue(eventKindsValueAtom)
  const wordsOf = useEventWords(kinds)
  const valueWords = useValueWords()
  const paceWords = usePaceWords()
  const nameOf = useIdNames(kinds, sight)
  const eventOf = (name: string) =>
    t("sight.quoted", { label: wordsOf(name)?.label ?? t("sight.unknownEvent") })
  /** The id stays beside the name: it is what my yes holds, whatever takes that name later. */
  const heldOf = (on: ReadonlyArray<string>, field: string, value: RuleScalar) => {
    const label = nameOf(on, field, value)
    return label === null
      ? valueWords(value)
      : t("sight.named", { label, value: valueWords(value) })
  }
  const conditionsOf = (on: ReadonlyArray<string>, where: Readonly<Record<string, RuleScalar>>) =>
    f.list(
      Object.entries(where).map(([field, value]) =>
        t("sight.condition", { field, value: heldOf(on, field, value) }),
      ),
    )
  const events = f.list(sight.on.map(eventOf), "disjunction")
  const onEach = Object.entries(sight.whereOn).filter(
    ([event, where]) => sight.on.includes(event) && Object.keys(where).length > 0,
  )
  return (
    <span className="flex flex-col gap-0.5">
      <span className="text-primary">
        {Object.keys(sight.where).length === 0
          ? events
          : t("sight.whereAll", { events, conditions: conditionsOf(sight.on, sight.where) })}
      </span>
      {onEach.map(([event, where]) => (
        <span key={event}>
          {t("sight.whereOn", { event: eventOf(event), conditions: conditionsOf([event], where) })}
        </span>
      ))}
      {paceWords(sight).map((line) => (
        <span key={line}>{line}</span>
      ))}
    </span>
  )
}

/** What it launches: the action, this very version, and the inputs the rule fixes. */
const LaunchWords = ({ sight }: { readonly sight: AloneSight }) => {
  const t = useT(SdkWebMessages)
  const action = useActionWords()(sight.subject)
  const valueWords = useValueWords()
  const taken = sight.inputsFrom ?? {}
  const fromEvent = sight.gather === undefined ? "sight.fromEvent" : "sight.fromLastEvent"
  // One taken from the event wins over its fixed value, which is then what it falls back on.
  const inputs = [
    ...Object.entries(sight.inputs).map(([name, value]) => [name, valueWords(value)] as const),
    ...Object.entries(taken).map(([name, field]) => [name, t(fromEvent, { field })] as const),
  ].toSorted(([a], [b]) => a.localeCompare(b))
  return (
    <span className="flex flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-1.5">
        {action.label === null ? (
          <>
            <span className="font-mono text-mono-sm text-primary">{`${sight.subject.kind}:${sight.subject.name}`}</span>
            <span className="text-tertiary">{t("sight.actionGone")}</span>
          </>
        ) : (
          <>
            <span className="text-primary">{t("sight.quoted", { label: action.label })}</span>
            <Badge>{action.kind}</Badge>
            {action.digest === sight.digest ? <span>{t("sight.thisVersion")}</span> : null}
            {action.editor === null ? null : (
              <a href={hrefOf(action.editor)} className="text-link hover:underline">
                {t("sight.seeAction")}
              </a>
            )}
          </>
        )}
      </span>
      <span>
        {inputs.length === 0
          ? t("sight.noInput")
          : inputs
              .map(([name, value]) =>
                t("sight.input", {
                  name: action.inputs.get(name) ?? name,
                  value,
                }),
              )
              .join(" · ")}
      </span>
    </span>
  )
}

/** Where it runs: its workspace by name, where each event happens, or in none when it needs none. */
const WhereWords = ({ sight }: { readonly sight: AloneSight }) => {
  const t = useT(SdkWebMessages)
  const workspaces = useAtomValue(workspacesAtom)
  const catalog = useAtomValue(catalogValueAtom)
  const action = catalog === null ? null : launchableIn(catalog, sight.subject)
  if (action !== null && isOutsideWorkspaces(action)) return <>{t("sight.noWorkspace")}</>
  if (sight.workspace === null) return <>{t("sight.onTarget")}</>
  const known = AsyncResult.isSuccess(workspaces)
    ? workspaces.value.find((one) => one.id === sight.workspace)
    : undefined
  return (
    <span className="text-primary">
      {known === undefined ? t("sight.workspaceGone", { id: sight.workspace }) : known.name}
    </span>
  )
}

export interface SightViewProps {
  /** What would start alone: what I say yes to, drawn whole. */
  readonly sight: AloneSight
  /** Its title: « What would start alone » by default. */
  readonly title?: ReactNode
  /** More steps after Where (`Step`, numbered from 4). */
  readonly more?: ReactNode
  readonly className?: string | undefined
}

/**
 * What a rule would start alone (`AloneSight`), drawn as I say yes to it: When (its events and
 * conditions, how it gathers them, its own cap of a day), Launches (the action, this version, each input it fixes as `name = value`), Where.
 * `AloneSwitch` draws it beside its choice and the editor of an automation as « What will happen »:
 * the fingerprint sent with my yes is that of this very sight (`seenOf`).
 */
export const SightView = ({ sight, title, more, className }: SightViewProps) => {
  const t = useT(SdkWebMessages)
  return (
    <PreviewCard title={title ?? t("sight.title")} icon={Sparkles} className={className}>
      <Steps>
        <Step number={1} title={t("sight.when")}>
          <WhenWords sight={sight} />
        </Step>
        <Step number={2} title={t("sight.launches")}>
          <LaunchWords sight={sight} />
        </Step>
        <Step number={3} title={t("sight.where")}>
          <WhereWords sight={sight} />
        </Step>
        {more}
      </Steps>
    </PreviewCard>
  )
}
