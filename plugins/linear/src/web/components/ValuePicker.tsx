import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Combobox,
  type ComboboxOption,
  Dialog,
  ErrorState,
  SkeletonText,
} from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { useMemo, useState } from "react"
import { LinearMessages } from "../../messages.ts"
import type { Issue, IssueState, Person, TeamValues } from "../../shared/index.ts"
import { teamsValuesAtom } from "../data/linear.ts"
import type { Setting } from "../model/changes.ts"

/** What a picker chooses: a state, a person, a priority, or labels. */
export type PickerKind = "state" | "assignee" | "priority" | "labels"

const PRIORITY_KEYS = [
  "priority.none",
  "priority.urgent",
  "priority.high",
  "priority.medium",
  "priority.low",
] as const

/** The priorities in the order of a picker: urgent first, none last. */
const PRIORITY_ORDER = [1, 2, 3, 4, 0] as const

/** Each value once, by its name: the first team's order, then the others'. */
const byName = <A extends { readonly name: string }>(lists: ReadonlyArray<ReadonlyArray<A>>) => {
  const seen = new Map<string, A>()
  for (const list of lists) for (const one of list) if (!seen.has(one.name)) seen.set(one.name, one)
  return [...seen.values()]
}

const Body = ({
  kind,
  issues,
  me,
  values,
  onPick,
}: {
  readonly kind: PickerKind
  readonly issues: ReadonlyArray<Issue>
  readonly me: Person | null
  readonly values: ReadonlyMap<string, TeamValues>
  readonly onPick: (setting: Setting, statesOf: (team: string) => ReadonlyArray<IssueState>) => void
}) => {
  const t = useT(LinearMessages)
  const all = [...values.values()]
  const statesOf = (team: string) =>
    issues
      .filter((one) => one.team.id === team)
      .flatMap((one) => values.get(one.team.key)?.states ?? [])
  const labelsHeld = useMemo(
    () => [...new Set(issues.flatMap((one) => one.labels.map((label) => label.id)))],
    [issues],
  )
  const [labels, setLabels] = useState<ReadonlyArray<string>>(labelsHeld)
  switch (kind) {
    case "state": {
      const options: ReadonlyArray<ComboboxOption<string>> = byName(
        all.map((one) => one.states),
      ).map((state) => ({ value: state.name, label: state.name }))
      return (
        <Combobox
          defaultOpen
          aria-label={t("shortcut.state")}
          placeholder={t("picker.search")}
          options={options}
          value={issues.length === 1 ? (issues[0]?.state.name ?? null) : null}
          onChange={(name) => {
            if (name !== null) onPick({ _tag: "State", name }, statesOf)
          }}
        />
      )
    }
    case "assignee": {
      const people = byName(all.map((one) => one.members))
      const options: ReadonlyArray<ComboboxOption<string>> = [
        ...(me === null ? [] : [{ value: me.id, label: t("picker.me", { name: me.name }) }]),
        ...people
          .filter((one) => one.id !== me?.id)
          .map((one) => ({ value: one.id, label: one.name, keywords: [one.handle] })),
        { value: "", label: t("picker.nobody") },
      ]
      return (
        <Combobox
          defaultOpen
          aria-label={t("shortcut.assignMe")}
          placeholder={t("picker.search")}
          options={options}
          value={issues.length === 1 ? (issues[0]?.assignee?.id ?? "") : null}
          onChange={(id) => {
            if (id !== null) onPick({ _tag: "Assignee", person: id === "" ? null : id }, statesOf)
          }}
        />
      )
    }
    case "priority":
      return (
        <Combobox
          defaultOpen
          aria-label={t("shortcut.priority")}
          placeholder={t("picker.search")}
          options={PRIORITY_ORDER.map((priority) => ({
            value: String(priority),
            label: t(PRIORITY_KEYS[priority]),
          }))}
          value={issues.length === 1 ? String(issues[0]?.priority ?? "") : null}
          onChange={(value) => {
            if (value !== null) onPick({ _tag: "Priority", priority: Number(value) }, statesOf)
          }}
        />
      )
    case "labels": {
      const options = byName(all.map((one) => one.labels)).map((label) => ({
        value: label.id,
        label: label.name,
      }))
      return (
        <div className="flex flex-col gap-3">
          <Combobox
            multiple
            defaultOpen
            aria-label={t("picker.labels")}
            placeholder={t("picker.search")}
            options={options}
            value={labels}
            onChange={setLabels}
          />
          <Button
            className="self-end"
            onClick={() =>
              onPick(
                {
                  _tag: "Labels",
                  add: labels.filter((id) => !labelsHeld.includes(id)),
                  remove: labelsHeld.filter((id) => !labels.includes(id)),
                },
                statesOf,
              )
            }
          >
            {t("picker.apply")}
          </Button>
        </div>
      )
    }
  }
}

/**
 * One picker for every value I set on issues: a state, a person, a priority or labels, from what
 * their teams offer. Several issues at once: a state is chosen by its name, and each issue gets its
 * own team's state of that name.
 */
export const ValuePicker = ({
  kind,
  issues,
  me,
  onPick,
  onClose,
}: {
  readonly kind: PickerKind
  readonly issues: ReadonlyArray<Issue>
  readonly me: Person | null
  readonly onPick: (setting: Setting, statesOf: (team: string) => ReadonlyArray<IssueState>) => void
  readonly onClose: () => void
}) => {
  const t = useT(LinearMessages)
  const teams = [...new Set(issues.map((one) => one.team.key))].sort().join(",")
  const values = useAtomValue(teamsValuesAtom(teams))
  const count = issues.length
  const title =
    kind === "state"
      ? t("picker.state", { count })
      : kind === "assignee"
        ? t("picker.assignee", { count })
        : kind === "priority"
          ? t("picker.priority", { count })
          : t("picker.labels")
  return (
    <Dialog
      open
      size="sm"
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={title}
      description={count === 1 ? issues[0]?.key : issues.map((one) => one.key).join(", ")}
    >
      {AsyncResult.isSuccess(values) ? (
        <Body kind={kind} issues={issues} me={me} values={values.value} onPick={onPick} />
      ) : AsyncResult.isFailure(values) ? (
        <ErrorState title={t("picker.unreadable")} />
      ) : (
        <div className="flex flex-col gap-2" aria-busy>
          <span className="sr-only">
            <TextView text={LinearMessages.text("picker.loading")} />
          </span>
          <SkeletonText lines={2} />
        </div>
      )}
    </Dialog>
  )
}
