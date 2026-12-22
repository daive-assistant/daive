import {
  type LaunchPlan,
  SessionKindMessages,
  type Workspace,
  workspacesFor,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Button,
  Field,
  InlineNotice,
  Input,
  RadioGroup,
  Select,
  Switch,
  Textarea,
} from "@daive/sdk/ui"
import { hrefOf, WorkspacesField } from "@daive/sdk/web"
import { Eye, FolderPlus, Hash, SquareCheckBig } from "lucide-react"
import { type ReactNode, useState } from "react"
import { LoopsMessages } from "../../messages.ts"
import { LABEL_AT_MOST, LOOP_MODES } from "../../shared/document.ts"
import { LOOP_INPUTS } from "../../shared/loop.ts"
import {
  chosen,
  type FormField,
  type FormIssue,
  type LoopForm,
  numberTyped,
  startIn,
} from "../model/form.ts"
import { LoopPreview } from "./LoopPreview.tsx"

/** What each group of fields gets: the form, how it changes, what to say of a field. */
export interface FieldsProps {
  readonly form: LoopForm
  readonly change: (change: (now: LoopForm) => LoopForm) => void
  readonly issues: ReadonlyArray<FormIssue>
}

/** A field's place on the page, which an issue leads to. */
const At = ({ field, children }: { readonly field: FormField; readonly children: ReactNode }) => (
  <div data-field={field} className="min-w-0 scroll-mt-24">
    {children}
  </div>
)

const errorOf = (issues: ReadonlyArray<FormIssue>, field: FormField): ReactNode => {
  const issue = issues.find((one) => one.field === field)
  return issue === undefined ? undefined : <TextView text={issue.text} />
}

export const GoalFields = ({
  form,
  change,
  issues,
  named,
}: FieldsProps & {
  /** The form of a loop I keep: it has a name. */
  readonly named: boolean
}) => {
  const t = useT(LoopsMessages)
  return (
    <>
      {named ? (
        <At field="label">
          <Field
            label={t("field.name")}
            help={t("field.name.help")}
            error={errorOf(issues, "label")}
          >
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                maxLength={LABEL_AT_MOST}
                value={form.label}
                onChange={(event) => {
                  const label = event.target.value
                  change((now) => ({ ...now, label }))
                }}
              />
            )}
          </Field>
        </At>
      ) : null}
      <At field="goal">
        <Field label={t("field.goal")} help={t("field.goal.help")} error={errorOf(issues, "goal")}>
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              autosize={{ minRows: 3, maxRows: 14 }}
              placeholder={t("field.goal.placeholder")}
              value={form.goal}
              onChange={(event) => {
                const goal = event.target.value
                change((now) => ({ ...now, goal }))
              }}
            />
          )}
        </Field>
      </At>
    </>
  )
}

export const CheckFields = ({
  form,
  change,
  issues,
  plan,
}: FieldsProps & {
  /** The launch being drafted, whose folder the check is tried in; `null` until it is known. */
  readonly plan: LaunchPlan | null
}) => {
  const t = useT(LoopsMessages)
  return (
    <>
      <RadioGroup
        aria-label={t("field.done")}
        variant="cards"
        columns={3}
        value={form.done}
        onChange={(done) => change((now) => ({ ...now, done }))}
        options={[
          {
            value: "number",
            icon: Hash,
            label: t("done.number"),
            description: t("done.number.help"),
          },
          {
            value: "pass",
            icon: SquareCheckBig,
            label: t("done.pass"),
            description: t("done.pass.help"),
          },
          { value: "watch", icon: Eye, label: t("done.watch"), description: t("done.watch.help") },
        ]}
      />
      {form.done === "watch" ? null : (
        <>
          <At field="check">
            <Field
              label={t("field.check")}
              help={t("field.check.help")}
              error={errorOf(issues, "check")}
            >
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  invalid={ids.invalid}
                  className="font-mono"
                  spellCheck={false}
                  placeholder="pnpm test"
                  value={form.check}
                  onChange={(event) => {
                    const check = event.target.value
                    change((now) => ({ ...now, check }))
                  }}
                />
              )}
            </Field>
          </At>
          {plan === null ? null : (
            <section
              aria-label={t("field.try")}
              className="rounded-xl border border-subtle bg-sunken/50 p-3"
            >
              <LoopPreview plan={plan} choose={(inputs) => change((now) => chosen(now, inputs))} />
            </section>
          )}
          {form.done === "number" ? (
            <At field="until">
              <Field
                label={t("field.until")}
                help={t("field.until.help")}
                error={errorOf(issues, "until")}
              >
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    invalid={ids.invalid}
                    className="max-w-80 font-mono"
                    spellCheck={false}
                    placeholder="# failed = 0"
                    value={form.until}
                    onChange={(event) => {
                      const until = event.target.value
                      change((now) => ({ ...now, until }))
                    }}
                  />
                )}
              </Field>
            </At>
          ) : null}
        </>
      )}
    </>
  )
}

export const WhereFields = ({
  form,
  change,
  issues,
  workspaces,
  named,
}: FieldsProps & {
  readonly workspaces: ReadonlyArray<Workspace>
  readonly named: boolean
}) => {
  const t = useT(LoopsMessages)
  const text = useText()
  return (
    <>
      {named ? (
        <WorkspacesField
          value={form.workspaces}
          onChange={(only) =>
            change((now) => ({
              ...now,
              workspaces: only,
              workspace: startIn(now.workspace, { workspaces: only }, workspaces),
            }))
          }
        />
      ) : null}
      <At field="workspace">
        {workspaces.length === 0 ? (
          <InlineNotice tone="warning">
            <span className="flex flex-wrap items-center gap-3">
              {t("field.noWorkspace")}
              <Button size="sm" icon={FolderPlus} href={hrefOf("/workspaces")}>
                {t("field.addWorkspace")}
              </Button>
            </span>
          </InlineNotice>
        ) : (
          <Field
            label={t("field.workspace")}
            help={named ? t("field.workspace.keptHelp") : undefined}
            error={errorOf(issues, "workspace")}
          >
            {(ids) => (
              <Select<string>
                id={ids.id}
                aria-describedby={ids.describedBy}
                invalid={ids.invalid}
                className="w-full max-w-80"
                placeholder={t("field.workspace.placeholder")}
                value={form.workspace}
                onChange={(workspace) => change((now) => ({ ...now, workspace }))}
                options={workspacesFor(named ? form : {}, workspaces).map((one) => ({
                  value: one.id,
                  label: one.name,
                }))}
              />
            )}
          </Field>
        )}
      </At>
      <Switch
        checked={form.isolated}
        onChange={(isolated) => change((now) => ({ ...now, isolated }))}
        label={t("field.isolated")}
        description={t("field.isolated.help")}
      />
      <Field label={t("field.mode")}>
        {(ids) => (
          <Select
            id={ids.id}
            aria-describedby={ids.describedBy}
            className="w-full max-w-80"
            value={form.mode}
            onChange={(mode) => change((now) => ({ ...now, mode }))}
            options={LOOP_MODES.map((mode) => ({
              value: mode,
              label: text(SessionKindMessages.text(`input.mode.${mode}`)),
            }))}
          />
        )}
      </Field>
    </>
  )
}

/**
 * A number and its unit. What I type stays as typed (`0.` on the way to `0.5`) while it says the
 * number the form holds.
 */
const NumberField = ({
  name,
  form,
  change,
  issues,
  label,
  unit,
  help,
}: FieldsProps & {
  readonly name: "every" | "rounds" | "hours" | "dollars"
  readonly label: string
  readonly unit: string
  readonly help?: string
}) => {
  const value = form[name]
  const [typed, setTyped] = useState("")
  const shown = Object.is(numberTyped(typed), value) ? typed : value === null ? "" : String(value)
  const fallback = name === "every" ? "" : String(LOOP_INPUTS[name].default)
  return (
    <At field={name}>
      <Field label={label} help={help} error={errorOf(issues, name)}>
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            inputMode="decimal"
            placeholder={fallback}
            value={shown}
            trailing={<span className="text-small text-tertiary">{unit}</span>}
            onChange={(event) => {
              setTyped(event.target.value)
              const next = numberTyped(event.target.value)
              change((now) => ({ ...now, [name]: next }))
            }}
          />
        )}
      </Field>
    </At>
  )
}

export const BoundFields = (props: FieldsProps) => {
  const t = useT(LoopsMessages)
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NumberField
          {...props}
          name="rounds"
          label={t("field.rounds")}
          unit={t("field.rounds.unit")}
          help={t("input.rounds.help")}
        />
        <NumberField
          {...props}
          name="hours"
          label={t("field.hours")}
          unit={t("field.hours.unit")}
          help={t("input.hours.help")}
        />
        <NumberField
          {...props}
          name="dollars"
          label={t("field.dollars")}
          unit={t("field.dollars.unit")}
          help={t("input.dollars.help")}
        />
      </div>
      <div className="max-w-80">
        <NumberField
          {...props}
          name="every"
          label={t("field.every")}
          unit={t("field.every.unit")}
          help={t(props.form.done === "watch" ? "field.every.watchHelp" : "field.every.help")}
        />
      </div>
    </>
  )
}
