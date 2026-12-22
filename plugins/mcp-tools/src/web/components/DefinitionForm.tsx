import type { MyScript } from "@daive/plugin-scripts/shared"
import { type Issue, issueText } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Combobox, Field, Input, Switch, Textarea } from "@daive/sdk/ui"
import { useTypeWords } from "@daive/sdk/web"
import { Globe, Hand, Info, Quote, Send } from "lucide-react"
import type { ReactNode } from "react"
import { ToolsMessages } from "../../messages.ts"
import { fallbackOf, mustGive, parametersOf, targetParameterOf } from "../../shared/modelView.ts"
import { declaredOf, TOOL_LIMITS, type ToolDocument } from "../../shared/tool.ts"
import type { Draft } from "../model/tools.ts"

const Heading = ({
  children,
  help,
}: {
  readonly children: ReactNode
  readonly help?: ReactNode
}) => (
  <div className="flex flex-col gap-0.5">
    <h3 className="text-caption font-semibold tracking-wide text-tertiary uppercase">{children}</h3>
    {help === undefined ? null : <p className="text-small text-secondary">{help}</p>}
  </div>
)

/** A declaration as a row: its icon, its words, its switch. */
const Declaration = ({
  icon: Icon,
  label,
  help,
  checked,
  locked,
  onChange,
}: {
  readonly icon: typeof Send
  readonly label: string
  readonly help: string
  readonly checked: boolean
  /** Why it is on whatever I choose. */
  readonly locked?: string | undefined
  readonly onChange: (checked: boolean) => void
}) => (
  <div
    className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${checked ? "border-strong bg-accent-soft" : "border-subtle"}`}
  >
    <Icon
      aria-hidden
      className={`mt-0.5 size-4 shrink-0 ${checked ? "text-accent" : "text-tertiary"}`}
    />
    <Switch
      className="min-w-0 flex-1"
      label={label}
      description={help}
      checked={checked}
      disabledReason={locked}
      onChange={onChange}
    />
  </div>
)

/**
 * A tool's definition: its name and words for Claude, what Claude reads of each of its script's
 * inputs (their type stays the script's), what it does and who has it, its timeout and its group.
 * Shared by `Promote a script` and a tool's page.
 */
export const DefinitionForm = ({
  draft,
  onChange,
  script,
  issues,
  groups,
  narrow = false,
}: {
  readonly draft: Draft
  readonly onChange: (draft: Draft) => void
  /** The script it runs; `null` when it is gone. */
  readonly script: MyScript | null
  readonly issues: ReadonlyArray<Issue>
  /** The groups my tools already have. */
  readonly groups: ReadonlyArray<string>
  /** A narrow place (a dialog beside the preview): one column. */
  readonly narrow?: boolean | undefined
}) => {
  const t = useT(ToolsMessages)
  const typeWords = useTypeWords()
  const text = useText()
  const { document } = draft
  const declared = declaredOf(document)
  const scriptWrites = (script?.writes.length ?? 0) > 0
  const writes = declared.writes || scriptWrites
  const set = (next: Partial<ToolDocument>) =>
    onChange({ ...draft, document: { ...document, ...next } })
  const errorAt = (at: string) => {
    const found = issues.filter((issue) => issue.at === at)
    return found.length === 0 ? undefined : found.map((issue) => text(issueText(issue))).join(" ")
  }
  // The script's own words, whatever I typed: what Claude reads when I say nothing.
  const parameters = script === null ? [] : parametersOf(script)
  const target = script === null ? null : targetParameterOf(script)
  return (
    <div className="flex flex-col gap-6" data-testid="tools-definition">
      <div className="flex flex-col gap-3">
        <Heading>{t("form.identity")}</Heading>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t("field.name")}
            help={t("field.name.help")}
            error={errorAt("name")}
            required
          >
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={draft.name}
                invalid={errorAt("name") !== undefined}
                onChange={(event) => onChange({ ...draft, name: event.target.value.toLowerCase() })}
                className="font-mono"
                spellCheck={false}
              />
            )}
          </Field>
          <Field
            label={t("field.label")}
            help={t("field.label.help")}
            error={errorAt("label")}
            required
          >
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={document.label}
                maxLength={TOOL_LIMITS.labelChars}
                invalid={errorAt("label") !== undefined}
                onChange={(event) => set({ label: event.target.value })}
              />
            )}
          </Field>
        </div>
        <Field
          label={t("field.description")}
          help={t("field.description.help")}
          error={errorAt("description")}
          required
        >
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={document.description}
              invalid={errorAt("description") !== undefined}
              autosize={{ minRows: 3, maxRows: 10 }}
              onChange={(event) => set({ description: event.target.value })}
            />
          )}
        </Field>
      </div>

      <div className="flex flex-col gap-3">
        <Heading help={t("form.parametersHelp")}>{t("form.parameters")}</Heading>
        {parameters.length === 0 ? (
          <p className="rounded-lg border border-dashed border-subtle px-3 py-2.5 text-small text-tertiary">
            {t(script === null ? "form.parametersUnknown" : "form.parametersEmpty")}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-subtle overflow-hidden rounded-lg border border-subtle">
            {parameters.map((input) => {
              const own = document.parameters?.[input.name] ?? ""
              const fallback = fallbackOf(input)
              const error = errorAt(`parameters.${input.name}`)
              const errorId = `parameter-${input.name}-error`
              return (
                <li
                  key={input.name}
                  className="flex flex-col gap-1.5 px-3 py-2.5"
                  data-parameter={input.name}
                >
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <code className="font-mono text-mono-sm font-medium text-primary">
                      {input.name}
                    </code>
                    <span className="min-w-0 truncate text-caption text-secondary">
                      {typeWords(input.type)}
                    </span>
                    {mustGive(input) ? null : (
                      <span className="text-caption text-tertiary">{t("form.optional")}</span>
                    )}
                    {(input.default ?? null) === null ? null : (
                      <span className="inline-flex items-baseline gap-1 text-caption text-tertiary">
                        {t("form.default")}
                        <code className="rounded-sm bg-sunken px-1 font-mono text-secondary">
                          {JSON.stringify(input.default)}
                        </code>
                      </span>
                    )}
                    <span className="ml-auto truncate text-caption text-tertiary">
                      {input.name === target ? t("form.targetNote") : text(input.label)}
                    </span>
                  </div>
                  <Textarea
                    aria-label={input.name}
                    aria-describedby={error === undefined ? undefined : errorId}
                    value={own}
                    placeholder={fallback}
                    autosize={{ minRows: 1, maxRows: 5 }}
                    invalid={error !== undefined}
                    onChange={(event) =>
                      set({
                        parameters: { ...document.parameters, [input.name]: event.target.value },
                      })
                    }
                  />
                  {error === undefined ? null : (
                    <p id={errorId} className="text-caption text-danger">
                      {error}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {script !== null && script.outputs.length === 0 ? (
          <Banner tone="info" icon={Info}>
            {t("form.noOutput")}
          </Banner>
        ) : null}
      </div>

      <div className="flex flex-col gap-3">
        <Heading>{t("form.behaviour")}</Heading>
        <div className={narrow ? "grid gap-2" : "grid gap-2 sm:grid-cols-2"}>
          <Declaration
            icon={Send}
            label={t("field.writes")}
            help={t("field.writes.help")}
            checked={writes}
            locked={scriptWrites ? t("field.writes.locked") : undefined}
            onChange={(next) => set({ writes: next })}
          />
          <Declaration
            icon={Hand}
            label={t("field.confirm")}
            help={t("field.confirm.help")}
            checked={writes || declared.confirm}
            locked={writes ? t("field.confirm.locked") : undefined}
            onChange={(next) => set({ confirm: next })}
          />
          <Declaration
            icon={Quote}
            label={t("field.outside")}
            help={t("field.outside.help")}
            checked={declared.outside}
            onChange={(next) => set({ outside: next })}
          />
          <Declaration
            icon={Globe}
            label={t("field.everywhere")}
            help={t("field.everywhere.help")}
            checked={declared.everywhere}
            onChange={(next) => set({ everywhere: next })}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t("field.timeout")}
            help={t("field.timeout.help", { max: TOOL_LIMITS.maxTimeoutSeconds })}
            error={errorAt("timeout")}
          >
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                type="number"
                min={1}
                max={TOOL_LIMITS.maxTimeoutSeconds}
                value={document.timeout === 0 ? "" : String(declared.timeout)}
                invalid={errorAt("timeout") !== undefined}
                onChange={(event) => set({ timeout: Number(event.target.value) })}
              />
            )}
          </Field>
          <Field label={t("field.group")} help={t("field.group.help")} error={errorAt("group")}>
            {(ids) => (
              <Combobox
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={
                  document.group === undefined || document.group === "" ? null : document.group
                }
                placeholder={t("field.group.placeholder")}
                options={[...new Set([...groups, ...(document.group ? [document.group] : [])])].map(
                  (group) => ({ value: group, label: group }),
                )}
                creatable={(query) =>
                  query.trim() === "" ? null : query.trim().slice(0, TOOL_LIMITS.groupChars)
                }
                onChange={(group) => set({ group: group ?? "" })}
              />
            )}
          </Field>
        </div>
        {errorAt("script") === undefined ? null : (
          <Banner tone="danger">
            {issues
              .filter((issue) => issue.at === "script")
              .map((issue, index) => (
                <span key={index} className="block">
                  <TextView text={issueText(issue)} />
                </span>
              ))}
          </Banner>
        )}
      </div>
    </div>
  )
}
