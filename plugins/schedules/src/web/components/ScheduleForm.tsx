import {
  type ActionValue,
  DEFAULT_LATE,
  fingerprint,
  type Issue,
  issueText,
  type LatePolicy,
  parseSubjectKey,
  type Refused,
  subjectKey,
  type Text,
  type Value,
  type When,
  type Workspace,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, ConfirmDialog, Field, Input, Select } from "@daive/sdk/ui"
import {
  ActionField,
  causeTextOf,
  isConnectionLost,
  LateField,
  useShortcut,
  WhenField,
} from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Cause, Exit, Predicate } from "effect"
import { RotateCcw, Save, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import {
  DOCUMENT_VERSION,
  hintOf,
  LABEL_AT_MOST,
  type ScheduleDocument,
  type WorkspaceHint,
} from "../../shared/document.ts"
import { workspaceOfEntry } from "../../shared/entry.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { createScheduleAtom, saveScheduleAtom } from "../data/atoms.ts"
import { LastWeek } from "./LastWeek.tsx"
import type { ScheduleWorld } from "./world.ts"

/** What the form holds while I edit: the document's parts, its action as `ActionField` edits it. */
interface Draft {
  readonly label: string
  readonly when: When
  readonly late: LatePolicy
  readonly action: ActionValue
  /** The workspace picked here; `null`: none, its hint (if any) kept as it is. */
  readonly workspace: string | null
}

/** A new schedule: every weekday at 09:00, nothing picked yet. */
const NEW_WHEN: When = { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri"], at: ["09:00"] }

/** The draft of `entry` as its file says it, or of a new schedule. */
const draftOf = (entry: ScheduleEntry | null, workspaces: ReadonlyArray<Workspace>): Draft => {
  const document = entry?.document ?? null
  if (entry === null || document === null) {
    return {
      label: "",
      when: NEW_WHEN,
      late: DEFAULT_LATE,
      action: { subject: null, inputs: {} },
      workspace: workspaces.length === 1 ? (workspaces[0]?.id ?? null) : null,
    }
  }
  return {
    label: document.label,
    when: document.when,
    late: document.late ?? DEFAULT_LATE,
    action: { subject: parseSubjectKey(document.action), inputs: document.inputs },
    workspace: workspaceOfEntry(entry, workspaces)?.id ?? null,
  }
}

/** The document `draft` makes; `null` while it names no action. */
const documentOf = (
  draft: Draft,
  before: ScheduleDocument | null,
  workspaces: ReadonlyArray<Workspace>,
): ScheduleDocument | null => {
  if (draft.action.subject === null) return null
  const picked = workspaces.find((one) => one.id === draft.workspace)
  const workspace: WorkspaceHint | undefined =
    picked !== undefined ? hintOf(picked) : before?.workspace
  // The default is left out of a file that did not say it, so that a save changes nothing else.
  const late =
    before?.late === undefined &&
    fingerprint(draft.late as Value) === fingerprint(DEFAULT_LATE as Value)
      ? undefined
      : draft.late
  return {
    version: DOCUMENT_VERSION,
    label: draft.label.trim(),
    when: draft.when,
    action: subjectKey(draft.action.subject),
    inputs: draft.action.inputs,
    ...(workspace === undefined ? {} : { workspace }),
    ...(late === undefined ? {} : { late }),
  }
}

/** The issues of a refusal, by the field they are about. */
const issuesAt = (issues: ReadonlyArray<Issue>, at: string): ReadonlyArray<Text> =>
  issues.filter((issue) => issue.at === at).map(issueText)

/** The refusal in `cause`, when it is one. */
const refusalOf = (cause: Cause.Cause<unknown>): Refused | null => {
  const error = Cause.squash(cause)
  return Predicate.isTagged(error, "Refused") ? (error as Refused) : null
}

/** The key of the refusal a save gets when the file changed since I opened it. */
const CHANGED = `${ScheduleMessages.namespace}.refused.changed`

/**
 * A schedule's form, in place (`e`): its label, its moment (`WhenField`), what to do with a time
 * missed (`LateField`), its action and inputs (`ActionField`), its workspace. `Save ⌘S` writes the
 * file read (`SaveSchedule` with its digest); a file changed meanwhile is refused, and I choose
 * between theirs and mine. With no entry, it is a new schedule's (`CreateSchedule`). The file goes
 * in git: no secret in it.
 */
export const ScheduleForm = ({
  entry,
  world,
  onDone,
  onCancel,
}: {
  /** The schedule as it is now; `null` for a new one. */
  readonly entry: ScheduleEntry | null
  readonly world: ScheduleWorld
  /** Saved or created: its name. */
  readonly onDone: (name: string) => void
  readonly onCancel: () => void
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const workspaces = world.workspaces ?? []
  const [draft, setDraft] = useState<Draft>(() => draftOf(entry, workspaces))
  const [opened, setOpened] = useState<Draft>(draft)
  const [discarding, setDiscarding] = useState(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(opened)
  const [base, setBase] = useState(entry?.digest ?? "")
  const [pending, setPending] = useState(false)
  const [refused, setRefused] = useState<Refused | null>(null)
  const [failure, setFailure] = useState<Text | null>(null)
  const save = useAtomSet(saveScheduleAtom, { mode: "promiseExit" })
  const create = useAtomSet(createScheduleAtom, { mode: "promiseExit" })
  const before = entry?.document ?? null
  const document = documentOf(draft, before, workspaces)
  const changedOnDisk =
    refused !== null && "key" in refused.message && refused.message.key === CHANGED
  const issues = refused?.issues ?? []

  const submit = async (from: string) => {
    if (document === null || pending) return
    setPending(true)
    setRefused(null)
    setFailure(null)
    const exit =
      entry === null
        ? await create({ payload: { document } })
        : await save({ payload: { name: entry.name, document, base: from } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      onDone(exit.value.name)
      return
    }
    const refusal = refusalOf(exit.cause)
    if (refusal !== null) {
      setRefused(refusal)
      return
    }
    setFailure(
      isConnectionLost(Cause.squash(exit.cause))
        ? ScheduleMessages.text(entry === null ? "form.offline" : "form.notSaved")
        : causeTextOf(exit.cause),
    )
  }

  useShortcut(
    {
      id: "schedules.save",
      keys: ["mod+s"],
      scope: "editor",
      group: ScheduleMessages.text("shortcut.group"),
      label: ScheduleMessages.text("shortcut.save"),
      run: () => void submit(base),
    },
    [document, base, pending],
  )
  useShortcut(
    {
      id: "schedules.close",
      keys: ["escape"],
      scope: "editor",
      group: ScheduleMessages.text("shortcut.group"),
      label: ScheduleMessages.text("shortcut.close"),
      run: () => {
        if (dirty) setDiscarding(true)
        else onCancel()
      },
    },
    [dirty, onCancel],
  )

  const set = (change: Partial<Draft>) => setDraft((now) => ({ ...now, ...change }))
  const kindLabel = (kind: string) => {
    const info = world.kinds?.find((one) => one.kind === kind)
    return info === undefined ? kind : text(info.label)
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        void submit(base)
      }}
    >
      <Field
        label={t("form.label")}
        required
        error={issuesAt(issues, "label").map((one) => text(one))[0]}
      >
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={draft.label}
            maxLength={LABEL_AT_MOST}
            onChange={(event) => set({ label: event.target.value })}
          />
        )}
      </Field>
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-2 text-small font-medium text-primary">{t("form.when")}</legend>
        <WhenField value={draft.when} onChange={(when) => set({ when })} zone={world.zone} />
        {draft.when._tag === "Once" ? null : (
          <LastWeek when={draft.when} late={draft.late} now={world.now} zone={world.zone} />
        )}
        {issuesAt(issues, "when").map((one, index) => (
          <p key={index} role="alert" className="text-small text-danger">
            <TextView text={one} />
          </p>
        ))}
      </fieldset>
      <Field label={t("form.late")}>
        {(ids) => (
          <LateField
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={draft.late}
            onChange={(late) => set({ late })}
          />
        )}
      </Field>
      <ActionField
        value={draft.action}
        onChange={(action) => set({ action })}
        launchables={world.launchables}
        failed={false}
        entities={[null]}
        hasEvents
        issues={issuesAt(issues, "action")}
        kindLabel={kindLabel}
      />
      <Field label={t("form.workspace")} help={t("form.workspaceHelp")}>
        {(ids) => (
          <Select<string>
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={draft.workspace}
            placeholder={t("form.workspaceNone")}
            options={workspaces.map((one) => ({ value: one.id, label: one.name }))}
            onChange={(workspace) => set({ workspace })}
          />
        )}
      </Field>
      <p className="text-small text-secondary">{t("form.noSecret")}</p>
      {changedOnDisk ? (
        <Banner
          tone="warning"
          icon={TriangleAlert}
          actions={
            <>
              <Button
                size="sm"
                variant="secondary"
                icon={RotateCcw}
                onClick={() => {
                  const theirs = draftOf(entry, workspaces)
                  setDraft(theirs)
                  setOpened(theirs)
                  setBase(entry?.digest ?? "")
                  setRefused(null)
                }}
              >
                {t("form.loadTheirs")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const now = entry?.digest ?? ""
                  setBase(now)
                  void submit(now)
                }}
              >
                {t("form.keepMine")}
              </Button>
            </>
          }
        >
          {t("form.changed")}
        </Banner>
      ) : refused !== null ? (
        <Banner tone="danger" icon={TriangleAlert}>
          <TextView text={refused.message} />
        </Banner>
      ) : null}
      {failure === null ? null : (
        <Banner tone="danger" icon={TriangleAlert}>
          <TextView text={failure} />
        </Banner>
      )}
      <div className="flex items-center justify-end gap-2 border-t border-subtle pt-4">
        <Button variant="secondary" shortcut="escape" onClick={onCancel}>
          {t("form.discard")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          icon={Save}
          shortcut="mod+s"
          pending={pending}
          disabled={document === null}
        >
          {entry === null ? t("form.create") : t("form.save")}
        </Button>
      </div>
      <ConfirmDialog
        open={discarding}
        onOpenChange={setDiscarding}
        title={t("discard.title")}
        body={t("discard.body")}
        confirmLabel={t("discard.confirm")}
        tone="danger"
        onConfirm={onCancel}
      />
    </form>
  )
}
