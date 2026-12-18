import {
  aloneSightOf,
  type EventKind,
  type Launchable,
  type RuleMode,
  type Text,
  type Workspace,
} from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  EditorLayout,
  Field,
  FormOutline,
  FormSection,
  type FormSectionStatus,
  Input,
  PreviewCard,
  RadioGroup,
  Select,
  Step,
  Steps,
  Switch,
} from "@daive/sdk/ui"
import { SightView, useEventWords } from "@daive/sdk/web"
import { FolderGit2, Play, Radio, Sparkles, Tag, TriangleAlert, Zap } from "lucide-react"
import type { ReactNode } from "react"
import { AutomationsWebMessages } from "../messages.ts"
import {
  conditionCount,
  type Editing,
  type EditorIssue,
  entityKindsOf,
  issuesIn,
  launchableOf,
  type SectionId,
  sectionAnchor,
  specOf,
  watchesUntargeted,
} from "../model/editor.ts"
import { ActionSection } from "./ActionSection.tsx"
import { EventsSection } from "./EventsSection.tsx"
import { MODE_ICONS } from "./looks.ts"

const ICONS = {
  identity: Tag,
  events: Radio,
  action: Play,
  where: FolderGit2,
  mode: Zap,
} as const satisfies Record<SectionId, unknown>

const TITLES = {
  identity: "editor.identity",
  events: "editor.events",
  action: "editor.action",
  where: "editor.where",
  mode: "editor.mode",
} as const satisfies Record<SectionId, string>

const DESCRIPTIONS = {
  identity: "editor.identityHelp",
  events: "editor.eventsHelp",
  action: "editor.actionHelp",
  where: "editor.whereHelp",
  mode: "editor.modeHelp",
} as const satisfies Record<SectionId, string>

/** "Where": the workspace it runs in at an event on no target, outside a run. */
const WhereSection = ({
  editing,
  setEditing,
  workspaces,
  failed,
}: {
  readonly editing: Editing
  readonly setEditing: (next: Editing) => void
  readonly workspaces: ReadonlyArray<Workspace> | null
  readonly failed: boolean
}) => {
  const t = useT(AutomationsWebMessages)
  const chosen = editing.workspace
  const known = workspaces?.some((one) => one.id === chosen) ?? true
  const options = [
    { value: "", label: t("where.none") },
    ...(workspaces ?? []).map((workspace) => ({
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
      <Field label={t("where.label")} help={t("where.hint")}>
        {(ids) => (
          <Select<string>
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={workspaces === null ? null : (chosen ?? "")}
            options={options}
            disabled={workspaces === null && !failed}
            placeholder={t("where.loading")}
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
      {editing.start === "alone" ? t("summary.alone") : t("summary.ask")}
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
  const sight =
    editing.subject === null || editing.events.length === 0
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
        <Step number={1} title={t("summary.when")} muted={labels.length === 0}>
          {labels.length === 0
            ? t("summary.noEvents")
            : t("summary.events", {
                events: f.list(
                  labels.map((label) => t("summary.quoted", { label })),
                  "disjunction",
                ),
              })}
          {conditions === 0 ? null : ` ${t("summary.conditions", { count: conditions })}`}
        </Step>
        <Step number={2} title={t("summary.launch")} muted={action === null}>
          {action === null ? t("summary.noAction") : t("summary.action", { action })}
          {fixed === 0 ? null : ` ${t("summary.fixed", { count: fixed })}`}
          {untargeted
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
  /** Under the sections: "Save", and what goes with it. */
  readonly footer: ReactNode
}

/**
 * The editor of an automation, laid out as every guided editor: numbered sections (Name, When,
 * Launch, Where only when one of its events happens to no target, How it starts), each with its
 * status; their outline and "What will happen" beside them.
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
  footer,
}: RuleFormProps) => {
  const t = useT(AutomationsWebMessages)
  const text = useText()
  const entities = kinds === null ? [] : entityKindsOf(editing.events, kinds)
  const untargeted = watchesUntargeted(entities)
  const sections: ReadonlyArray<SectionId> = [
    "identity",
    "events",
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
        return editing.events.length > 0
      case "action":
        return editing.subject !== null
      case "where":
        return editing.workspace !== null
      case "mode":
        return true
    }
  }
  const statusOf = (section: SectionId): FormSectionStatus => {
    const count = issuesOf(section).length
    if (count > 0) return { issues: count }
    if (filled(section)) return "done"
    return section === "where" ? "empty" : "pending"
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
          <EventsSection
            editing={editing}
            setEditing={setEditing}
            kinds={kinds}
            failed={kindsFailed}
            issues={issuesOf("events")}
          />
        )
      case "action":
        return (
          <ActionSection
            editing={editing}
            setEditing={setEditing}
            launchables={launchables}
            failed={catalogFailed}
            entities={entities}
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
            failed={workspacesFailed}
          />
        )
      case "mode":
        return (
          <RadioGroup<RuleMode>
            aria-label={t("editor.mode")}
            variant="cards"
            columns={2}
            value={editing.start}
            onChange={(start) => setEditing({ ...editing, start })}
            options={[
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
        )
    }
  }
  const outline = sections.map((section) => ({
    id: sectionAnchor(section),
    title: t(TITLES[section]),
    status: statusOf(section),
    required: section !== "where" && section !== "mode",
  }))
  return (
    <EditorLayout
      top={<FormOutline variant="chips" sections={outline} />}
      aside={
        <>
          <FormOutline sections={outline} />
          <Summary
            editing={editing}
            kinds={kinds}
            launchables={launchables}
            workspaces={workspaces}
            untargeted={untargeted}
          />
        </>
      }
    >
      {sections.map((section, index) => (
        <FormSection
          key={section}
          id={sectionAnchor(section)}
          variant="step"
          icon={ICONS[section]}
          step={index + 1}
          title={t(TITLES[section])}
          description={t(DESCRIPTIONS[section])}
          optional={section === "where"}
          status={statusOf(section)}
        >
          {body(section)}
        </FormSection>
      ))}
      {footer}
    </EditorLayout>
  )
}
