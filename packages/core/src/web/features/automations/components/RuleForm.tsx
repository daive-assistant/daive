import {
  aloneSightOf,
  type EventKind,
  type Launchable,
  type RuleMode,
  type Text,
  type Workspace,
  whenText,
  worksIn,
} from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Field,
  type FormSectionStatus,
  Input,
  PreviewCard,
  RadioGroup,
  SegmentedControl,
  Select,
  Step,
  Steps,
  Switch,
  Wizard,
  type WizardControl,
  type WizardProps,
} from "@daive/sdk/ui"
import {
  ActionField,
  LateField,
  SightView,
  useEventWords,
  usePaceWords,
  WhenField,
} from "@daive/sdk/web"
import {
  Clock,
  FolderGit2,
  Gauge,
  Play,
  Radio,
  Sparkles,
  Tag,
  TriangleAlert,
  Zap,
} from "lucide-react"
import { type ReactNode, useEffect } from "react"
import { AutomationsWebMessages } from "../messages.ts"
import {
  conditionCount,
  type Editing,
  type EditorIssue,
  entitiesOf,
  issuesIn,
  kindsWatched,
  launchableOf,
  type RuleTrigger,
  type SectionId,
  STEP_IDS,
  STEPS,
  type StepId,
  sectionAnchor,
  specOf,
  watchesUntargeted,
  worksNowhere,
} from "../model/editor.ts"
import { EventsSection } from "./EventsSection.tsx"
import { MODE_ICONS } from "./looks.ts"
import { PaceSection } from "./PaceSection.tsx"

const ICONS = {
  identity: Tag,
  events: Radio,
  pace: Gauge,
  action: Play,
  where: FolderGit2,
  mode: Zap,
} as const satisfies Record<SectionId, unknown>

const TITLES = {
  identity: "editor.identity",
  events: "editor.events",
  pace: "editor.pace",
  action: "editor.action",
  where: "editor.where",
  mode: "editor.mode",
} as const satisfies Record<SectionId, string>

const DESCRIPTIONS = {
  identity: "editor.identityHelp",
  events: "editor.eventsHelp",
  pace: "editor.paceHelp",
  action: "editor.actionHelp",
  where: "editor.whereHelp",
  mode: "editor.modeHelp",
} as const satisfies Record<SectionId, string>

/**
 * "When": an event happens (its events and their conditions), or at a time (its moment, and what
 * it does with a time Daive could not keep).
 */
const WhenSection = ({
  editing,
  setEditing,
  events,
  issues,
}: {
  readonly editing: Editing
  readonly setEditing: (next: Editing) => void
  readonly events: ReactNode
  readonly issues: ReadonlyArray<Text>
}) => {
  const t = useT(AutomationsWebMessages)
  const text = useText()
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <SegmentedControl<RuleTrigger>
        aria-label={t("editor.trigger")}
        value={editing.trigger}
        onChange={(trigger) => setEditing({ ...editing, trigger })}
        options={[
          { value: "event", label: t("editor.trigger.event"), icon: Radio },
          { value: "schedule", label: t("editor.trigger.schedule"), icon: Clock },
        ]}
      />
      {editing.trigger === "event" ? (
        events
      ) : (
        <>
          <WhenField
            value={editing.schedule.when}
            onChange={(when) => setEditing({ ...editing, schedule: { ...editing.schedule, when } })}
          />
          {issues.length === 0 ? null : (
            <Banner tone="danger" icon={TriangleAlert}>
              {issues.map((issue) => text(issue)).join(" ")}
            </Banner>
          )}
          <Field label={t("editor.late")}>
            {(ids) => (
              <LateField
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={editing.schedule.late}
                onChange={(late) =>
                  setEditing({ ...editing, schedule: { ...editing.schedule, late } })
                }
              />
            )}
          </Field>
        </>
      )}
    </div>
  )
}

/** "Where": the workspace it runs in at an event on no target, outside a run, or at a time. */
const WhereSection = ({
  editing,
  setEditing,
  workspaces,
  action,
  failed,
  issues,
}: {
  readonly editing: Editing
  readonly setEditing: (next: Editing) => void
  readonly workspaces: ReadonlyArray<Workspace> | null
  /** What it launches: only the workspaces it runs in, and the one picked, are offered. */
  readonly action: Launchable | undefined
  readonly failed: boolean
  readonly issues: ReadonlyArray<Text>
}) => {
  const text = useText()
  const t = useT(AutomationsWebMessages)
  const scheduled = editing.trigger === "schedule"
  const chosen = editing.workspace
  const known = workspaces?.some((one) => one.id === chosen) ?? true
  const offered = (workspaces ?? []).filter(
    (one) => one.id === chosen || worksIn(action ?? {}, one.id, workspaces ?? []),
  )
  const options = [
    // At a time, it needs one: there is no "none".
    ...(scheduled ? [] : [{ value: "", label: t("where.none") }]),
    ...offered.map((workspace) => ({
      value: workspace.id,
      label: workspace.name,
      icon: FolderGit2,
      ...(workspace.available ? {} : { description: t("where.unavailable") }),
    })),
    ...(chosen !== null && !known
      ? [
          {
            value: chosen,
            label: t("where.missing"),
            icon: TriangleAlert,
            disabledReason: t("where.missingReason"),
          },
        ]
      : []),
  ]
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {failed ? (
        <Banner tone="danger" icon={TriangleAlert}>
          {t("where.failed")}
        </Banner>
      ) : null}
      <Field
        label={t("where.label")}
        help={t(scheduled ? "where.scheduleHint" : "where.hint")}
        required={scheduled}
        error={issues.length === 0 ? undefined : issues.map((issue) => text(issue)).join(" ")}
      >
        {(ids) => (
          <Select<string>
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={workspaces === null ? null : (chosen ?? (scheduled ? null : ""))}
            options={options}
            disabled={workspaces === null && !failed}
            placeholder={t(workspaces === null ? "where.loading" : "where.pick")}
            onChange={(id) => setEditing({ ...editing, workspace: id === "" ? null : id })}
          />
        )}
      </Field>
    </div>
  )
}

/** "How": after my go-ahead, or alone; and whether it is disabled. */
const HowStep = ({ editing, number }: { readonly editing: Editing; readonly number: number }) => {
  const t = useT(AutomationsWebMessages)
  return (
    <Step number={number} title={t("summary.how")}>
      {editing.start === "alone"
        ? t("summary.alone")
        : editing.start === "shadow"
          ? t("summary.shadow")
          : t("summary.ask")}
      {editing.enabled ? null : ` ${t("summary.disabled")}`}
    </Step>
  )
}

/**
 * "What will happen": once it has its events and an action Daive knows, what it would start alone
 * (`SightView`), the very drawing my yes is given on, then how it starts; before, the form in plain
 * sentences, as it stands.
 */
const Summary = ({
  editing,
  kinds,
  launchables,
  workspaces,
  untargeted,
}: {
  readonly editing: Editing
  readonly kinds: ReadonlyArray<EventKind> | null
  readonly launchables: ReadonlyArray<Launchable> | null
  readonly workspaces: ReadonlyArray<Workspace> | null
  readonly untargeted: boolean
}) => {
  const t = useT(AutomationsWebMessages)
  const f = useFormatters()
  const text = useText()
  const wordsOf = useEventWords(kinds)
  const paceWords = usePaceWords()
  const labels = editing.events.map((event) => wordsOf(event.name)?.label ?? t("event.unknown"))
  const conditions = conditionCount(editing.events)
  const launchable =
    editing.subject === null || launchables === null
      ? undefined
      : launchableOf(launchables, editing.subject)
  const action =
    editing.subject === null
      ? null
      : launchable === undefined
        ? `${editing.subject.kind}:${editing.subject.name}`
        : text(launchable.label)
  const fixed = Object.keys(editing.inputs).length
  const workspace = workspaces?.find((one) => one.id === editing.workspace)?.name ?? null
  const scheduled = editing.trigger === "schedule"
  const sight =
    editing.subject === null || (!scheduled && editing.events.length === 0)
      ? null
      : aloneSightOf(specOf("summary", editing, editing.subject), launchable ?? null)
  if (sight !== null) {
    return (
      <SightView
        sight={sight}
        title={t("summary.title")}
        more={<HowStep editing={editing} number={4} />}
      />
    )
  }
  return (
    <PreviewCard title={t("summary.title")} icon={Sparkles}>
      <Steps>
        <Step number={1} title={t("summary.when")} muted={!scheduled && labels.length === 0}>
          {scheduled
            ? t("summary.schedule", { when: text(whenText(editing.schedule.when)) })
            : labels.length === 0
              ? t("summary.noEvents")
              : t("summary.events", {
                  events: f.list(
                    labels.map((label) => t("summary.quoted", { label })),
                    "disjunction",
                  ),
                })}
          {scheduled || conditions === 0
            ? null
            : ` ${t("summary.conditions", { count: conditions })}`}
          {paceWords(specOf("summary", editing, editing.subject ?? { kind: "", name: "" })).map(
            (line) => ` ${line}.`,
          )}
        </Step>
        <Step number={2} title={t("summary.launch")} muted={action === null}>
          {action === null
            ? t("summary.noAction")
            : scheduled
              ? t("summary.scheduleAction", { action })
              : t("summary.action", { action })}
          {fixed === 0 ? null : ` ${t("summary.fixed", { count: fixed })}`}
          {scheduled
            ? ` ${
                workspace === null
                  ? t("summary.scheduleNowhere")
                  : t("summary.scheduleWhere", { workspace })
              }`
            : untargeted
              ? ` ${
                  workspace === null
                    ? t("summary.untargetedWaits")
                    : t("summary.untargeted", { workspace })
                }`
              : null}
        </Step>
        <HowStep editing={editing} number={3} />
      </Steps>
    </PreviewCard>
  )
}

export interface RuleFormProps {
  readonly editing: Editing
  readonly setEditing: (next: Editing) => void
  /** The kinds of event Daive knows; `null` while they are read. */
  readonly kinds: ReadonlyArray<EventKind> | null
  readonly kindsFailed: boolean
  /** Every action of the catalog; `null` while it is read. */
  readonly launchables: ReadonlyArray<Launchable> | null
  readonly catalogFailed: boolean
  /** The label of a kind of action. */
  readonly kindLabel: (kind: string) => string
  /** My workspaces; `null` while they are read. */
  readonly workspaces: ReadonlyArray<Workspace> | null
  readonly workspacesFailed: boolean
  /** What it lacks to be saved, shown once I tried to save. */
  readonly issues: ReadonlyArray<EditorIssue>
  /** The step shown. */
  readonly wizard: WizardControl<StepId>
  /** A new one is created from the last step; a saved one, saved from any. */
  readonly intent: WizardProps["intent"]
  /** Under the step: "Save", and what goes with it. */
  readonly footer: WizardProps["footer"]
  /**
   * Whether the runs of a kind of action can be dry runs; `null` while the catalog is read. A kind
   * that cannot greys "Dry run" out, saying why, and "Asks me first" is chosen.
   */
  readonly dryRuns: ((kind: string) => boolean) | null
  /** Under "How it starts": what it would have done these last 7 days (`BacktestSection`). */
  readonly backtest?: ReactNode
}

/**
 * The editor of an automation, one step at a time: its name and when (and how often, on events),
 * what it launches (and where, only when one of its events happens to no target and it works in a
 * workspace), how it starts, then "What will happen", which
 * is beside the other steps.
 */
export const RuleForm = ({
  editing,
  setEditing,
  kinds,
  kindsFailed,
  launchables,
  catalogFailed,
  kindLabel,
  workspaces,
  workspacesFailed,
  issues,
  wizard,
  intent,
  footer,
  dryRuns,
  backtest,
}: RuleFormProps) => {
  const t = useT(AutomationsWebMessages)
  const text = useText()
  const kind = editing.subject?.kind ?? null
  const noDryRun = kind !== null && dryRuns !== null && !dryRuns(kind)
  // Its kind of action cannot run dry: it asks me first instead.
  useEffect(() => {
    if (noDryRun && editing.start === "shadow") setEditing({ ...editing, start: "ask" })
  }, [noDryRun, editing.start])
  const entities =
    editing.trigger === "schedule" ? [null] : kinds === null ? [] : entitiesOf(editing, kinds)
  const nowhere = worksNowhere(editing, launchables)
  // It works in no workspace: one picked for another action is forgotten.
  useEffect(() => {
    if (nowhere && editing.workspace !== null) setEditing({ ...editing, workspace: null })
  }, [nowhere, editing.workspace])
  const untargeted = watchesUntargeted(entities) && !nowhere
  const sections: ReadonlyArray<SectionId> = [
    "identity",
    "events",
    ...(editing.trigger === "event" ? (["pace"] as const) : []),
    "action",
    ...(untargeted ? (["where"] as const) : []),
    "mode",
  ]
  const issuesOf = (section: SectionId): ReadonlyArray<Text> => issuesIn(issues, section)
  const filled = (section: SectionId): boolean => {
    switch (section) {
      case "identity":
        return editing.name.trim() !== ""
      case "events":
        return editing.trigger === "schedule" || editing.events.length > 0
      case "action":
        return editing.subject !== null
      case "where":
        return editing.workspace !== null
      case "pace":
      case "mode":
        return true
    }
  }
  const statusOf = (section: SectionId): FormSectionStatus => {
    const count = issuesOf(section).length
    if (count > 0) return { issues: count }
    if (filled(section)) return "done"
    return section === "where" && editing.trigger === "event" ? "empty" : "pending"
  }
  const body = (section: SectionId): ReactNode => {
    switch (section) {
      case "identity":
        return (
          <div className="flex flex-col gap-5">
            <Field
              label={t("editor.name")}
              required
              error={
                issuesOf("identity").length === 0
                  ? undefined
                  : issuesOf("identity")
                      .map((issue) => text(issue))
                      .join(" ")
              }
            >
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  value={editing.name}
                  placeholder={t("editor.namePlaceholder")}
                  onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                />
              )}
            </Field>
            <Switch
              checked={editing.enabled}
              onChange={(enabled) => setEditing({ ...editing, enabled })}
              label={t("editor.enabled")}
              description={t("editor.enabledHelp")}
            />
          </div>
        )
      case "events":
        return (
          <WhenSection
            editing={editing}
            setEditing={setEditing}
            issues={issuesOf("events")}
            events={
              <EventsSection
                editing={editing}
                setEditing={setEditing}
                kinds={kinds}
                failed={kindsFailed}
                issues={issuesOf("events")}
              />
            }
          />
        )
      case "pace":
        return <PaceSection editing={editing} setEditing={setEditing} issues={issuesOf("pace")} />
      case "action":
        return (
          <ActionField
            value={editing}
            onChange={setEditing}
            launchables={launchables}
            failed={catalogFailed}
            entities={entities}
            events={kinds === null ? [] : kindsWatched(editing, kinds)}
            hasEvents={editing.events.length > 0}
            issues={issuesOf("action")}
            kindLabel={kindLabel}
          />
        )
      case "where":
        return (
          <WhereSection
            editing={editing}
            setEditing={setEditing}
            workspaces={workspaces}
            action={
              editing.subject === null || launchables === null
                ? undefined
                : launchableOf(launchables, editing.subject)
            }
            failed={workspacesFailed}
            issues={issuesOf("where")}
          />
        )
      case "mode":
        return (
          <div className="flex flex-col gap-6">
            <RadioGroup<RuleMode>
              aria-label={t("editor.mode")}
              variant="cards"
              columns={3}
              value={editing.start}
              onChange={(start) => setEditing({ ...editing, start })}
              options={[
                {
                  value: "shadow",
                  label: t("mode.shadow"),
                  description: t("mode.shadowHelp"),
                  icon: MODE_ICONS.shadow,
                  ...(noDryRun ? { disabledReason: t("mode.shadowUnavailable") } : {}),
                },
                {
                  value: "ask",
                  label: t("mode.ask"),
                  description: t("mode.askHelp"),
                  icon: MODE_ICONS.ask,
                },
                {
                  value: "alone",
                  label: t("mode.alone"),
                  description: t("mode.aloneHelp"),
                  icon: MODE_ICONS.alone,
                },
              ]}
            />
            {backtest}
          </div>
        )
    }
  }
  const summary = (
    <Summary
      editing={editing}
      kinds={kinds}
      launchables={launchables}
      workspaces={workspaces}
      untargeted={untargeted}
    />
  )
  const f = useFormatters()
  const wordsOf = useEventWords(kinds)
  const listed = (...parts: ReadonlyArray<string | null | undefined>) =>
    parts.filter((part) => part != null && part.trim() !== "").join(" · ")
  const launched =
    editing.subject === null || launchables === null
      ? undefined
      : launchableOf(launchables, editing.subject)
  const summaries: Readonly<Partial<Record<StepId, string>>> = {
    when: listed(
      editing.name,
      editing.trigger === "schedule"
        ? text(whenText(editing.schedule.when))
        : f.list(
            editing.events.map((event) => wordsOf(event.name)?.label ?? t("event.unknown")),
            "disjunction",
          ),
    ),
    launch: listed(
      launched === undefined ? editing.subject?.name : text(launched.label),
      untargeted ? workspaces?.find((one) => one.id === editing.workspace)?.name : null,
    ),
    start: listed(t(`mode.${editing.start}`), editing.enabled ? null : t("summary.disabled")),
  }
  const steps = STEP_IDS.map((step) => {
    const mine: ReadonlyArray<SectionId> = STEPS[step]
    return {
      id: step,
      title: t(`editor.step.${step}`),
      description: t(`editor.step.${step}Help`),
      summary: summaries[step],
      sections: sections
        .filter((section) => mine.includes(section))
        .map((section) => ({
          id: sectionAnchor(section),
          icon: ICONS[section],
          title: t(TITLES[section]),
          description:
            section === "events" && editing.trigger === "schedule"
              ? t("editor.scheduleHelp")
              : section === "where" && editing.trigger === "schedule"
                ? t("where.scheduleHint")
                : t(DESCRIPTIONS[section]),
          optional: section === "where" && editing.trigger === "event",
          status: statusOf(section),
          children: body(section),
        })),
    }
  })
  return <Wizard {...wizard} steps={steps} intent={intent} aside={summary} footer={footer} />
}
