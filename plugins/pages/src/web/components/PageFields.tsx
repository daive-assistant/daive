import type { MyScript } from "@daive/plugin-scripts/shared"
import {
  isForm,
  isMarkdown,
  type TemplateFile,
  type TemplateInfo,
  titleOf as templateTitleOf,
} from "@daive/plugin-templates/shared"
import {
  assignable,
  type InputSpec,
  type Issue,
  issueText,
  type TargetKindInfo,
  type Value,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  ButtonColorPicker,
  Field,
  IconPicker,
  Input,
  IssueList,
  SchemaFields,
  Select,
  Textarea,
} from "@daive/sdk/ui"
import { inputFieldsOf } from "@daive/sdk/web"
import type { ReactNode } from "react"
import { PagesMessages } from "../../messages.ts"
import { bindingOn, givenBy, scriptMapping, sourceOfInput } from "../../shared/link.ts"
import type { InputSource, PageDocument } from "../../shared/page.ts"
import { DEFAULT_ICON } from "../model/look.ts"

/** What stands for « none » and « by itself » in a select: no name of anything holds a `*`. */
const NONE = "*"
const VALUE = "**"

/** `document` with `key` set to `value`, or without it. */
const withKey = <K extends keyof PageDocument>(
  document: PageDocument,
  key: K,
  value: PageDocument[K] | undefined,
): PageDocument => {
  const { [key]: _, ...rest } = document
  return (value === undefined ? rest : { ...rest, [key]: value }) as PageDocument
}

/** `record` with `name` set to `value`, or without it; `undefined` once empty. */
const withEntry = <A,>(
  record: Readonly<Record<string, A>> | undefined,
  name: string,
  value: A | undefined,
): Readonly<Record<string, A>> | undefined => {
  const { [name]: _, ...rest } = record ?? {}
  const next = value === undefined ? rest : { ...rest, [name]: value }
  return Object.keys(next).length === 0 ? undefined : next
}

const Section = ({
  title,
  help,
  children,
}: {
  readonly title: string
  readonly help: string
  readonly children: ReactNode
}) => (
  <section className="flex flex-col gap-4 border-t border-subtle pt-5">
    <div>
      <h2 className="text-heading text-primary">{title}</h2>
      <p className="text-small text-secondary">{help}</p>
    </div>
    {children}
  </section>
)

/** One input of the view: where its value comes from, and the value when I write it. */
const InputRow = ({
  input,
  document,
  kind,
  onChange,
}: {
  readonly input: InputSpec
  readonly document: PageDocument
  readonly kind: TargetKindInfo | undefined
  readonly onChange: (source: InputSource | undefined) => void
}) => {
  const t = useT(PagesMessages)
  const text = useText()
  const said = document.inputs?.[input.name]
  const fields = kind?.fields ?? []
  const own = sourceOfInput(withKey(document, "inputs", undefined), input, fields)
  const [field] = inputFieldsOf([input])
  const first =
    input.default ?? (input.type === "boolean" ? false : input.type === "number" ? 0 : "")
  return (
    <div className="flex flex-col gap-2">
      <Field
        label={text(input.label)}
        labelAside={<code className="font-mono text-mono-sm text-tertiary">{input.name}</code>}
      >
        {(ids) => (
          <Select
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={said === undefined ? NONE : "field" in said ? said.field : VALUE}
            options={[
              {
                value: NONE,
                label:
                  own !== null && "field" in own
                    ? t("inputs.sameName", { field: own.field })
                    : t(input.default === undefined ? "inputs.nothing" : "inputs.default"),
              },
              { value: VALUE, label: t("inputs.value") },
              ...fields
                .filter((one) => assignable(one.type, input.type))
                .map((one) => ({
                  value: one.name,
                  label: text(one.label),
                  group: kind === undefined ? "" : text(kind.label),
                })),
            ]}
            onChange={(next) =>
              onChange(
                next === NONE
                  ? undefined
                  : next === VALUE
                    ? { value: first as Value }
                    : { field: next },
              )
            }
          />
        )}
      </Field>
      {said !== undefined && "value" in said && field !== undefined ? (
        <SchemaFields
          fields={[{ ...field, label: t("inputs.valueOf", { name: input.name }) }]}
          values={{ [input.name]: said.value }}
          onChange={(_, value) => onChange({ value: (value ?? null) as Value })}
        />
      ) : null}
    </div>
  )
}

/**
 * What a page is and what it joins, field by field: its words and its look, its view, its script,
 * where it opens, and what each gives the other when their names do not say it. `own`: a part the
 * draft writes itself, which no name chooses.
 */
export const PageFields = ({
  document,
  onChange,
  views,
  scripts,
  kinds,
  view,
  script,
  own,
  issues,
}: {
  readonly document: PageDocument
  readonly onChange: (document: PageDocument) => void
  readonly views: ReadonlyArray<TemplateInfo>
  readonly scripts: ReadonlyArray<MyScript>
  readonly kinds: ReadonlyArray<TargetKindInfo>
  readonly view: TemplateFile | null
  readonly script: MyScript | null
  readonly own: { readonly view: boolean; readonly script: boolean }
  readonly issues: ReadonlyArray<Issue>
}) => {
  const t = useT(PagesMessages)
  const text = useText()
  const set = <K extends keyof PageDocument>(key: K, value: PageDocument[K] | undefined) =>
    onChange(withKey(document, key, value))
  const errorOf = (at: string) => {
    const found = issues.filter((one) => one.at === at || one.at?.startsWith(`${at}.`))
    return found.length === 0 ? undefined : (
      <IssueList
        issues={found.map((one, index) => <TextView key={index} text={issueText(one)} />)}
      />
    )
  }
  const kind = kinds.find((one) => one.kind === document.target)
  const given = view === null ? [] : givenBy(view)
  const mapping =
    view === null || script === null
      ? {}
      : scriptMapping(withKey(document, "scriptInputs", undefined), view, script)
  const binding = script === null ? undefined : bindingOn(script, document.target)
  return (
    <div className="flex max-w-2xl flex-col gap-6" data-testid="page-fields">
      <Field label={t("fields.title")} required error={errorOf("title")}>
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={document.title}
            maxLength={80}
            onChange={(event) => set("title", event.target.value)}
          />
        )}
      </Field>
      <Field label={t("fields.description")} help={t("fields.descriptionHelp")}>
        {(ids) => (
          <Textarea
            id={ids.id}
            aria-describedby={ids.describedBy}
            rows={2}
            value={document.description}
            onChange={(event) => set("description", event.target.value)}
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-6">
        <Field label={t("fields.icon")}>
          {(ids) => (
            <IconPicker
              id={ids.id}
              aria-labelledby={ids.labelId}
              value={document.icon ?? DEFAULT_ICON}
              onChange={(next) => set("icon", next === DEFAULT_ICON ? undefined : (next ?? "play"))}
            />
          )}
        </Field>
        <Field label={t("fields.color")}>
          {(ids) => (
            <ButtonColorPicker
              id={ids.id}
              aria-labelledby={ids.labelId}
              value={document.color ?? null}
              onChange={(next) => set("color", next ?? undefined)}
            />
          )}
        </Field>
      </div>
      <Field label={t("fields.target")} help={t("fields.targetHelp")} error={errorOf("target")}>
        {(ids) => (
          <Select
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={document.target ?? NONE}
            options={[
              { value: NONE, label: t("fields.menu") },
              ...kinds.map((one) => ({
                value: one.kind,
                label: t("fields.onTarget", { kind: text(one.label) }),
              })),
              ...(document.target === undefined || kind !== undefined
                ? []
                : [{ value: document.target, label: document.target }]),
            ]}
            onChange={(next) => set("target", next === NONE ? undefined : next)}
          />
        )}
      </Field>
      <Field
        label={t("fields.view")}
        help={own.view ? t("fields.viewOwn") : t("fields.viewHelp")}
        error={errorOf("view")}
        required
      >
        {(ids) =>
          own.view ? (
            <p id={ids.id} className="text-body text-primary">
              {t("fields.viewInDraft")}
            </p>
          ) : (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={document.view ?? null}
              placeholder={t("fields.pickView")}
              options={views
                .filter((one) => one.file !== null && !isMarkdown(one.file))
                .map((one) => ({
                  value: one.name,
                  label: text(templateTitleOf(one.name, one.file)),
                  description: t(
                    one.file !== null && isForm(one.file) ? "fields.aForm" : "fields.aView",
                  ),
                }))}
              onChange={(next) => set("view", next)}
            />
          )
        }
      </Field>
      <Field
        label={t("fields.script")}
        help={t(
          own.script
            ? "fields.scriptOwn"
            : view !== null && !isForm(view)
              ? "fields.scriptData"
              : "fields.scriptHelp",
        )}
        error={errorOf("script")}
      >
        {(ids) =>
          own.script ? (
            <p id={ids.id} className="text-body text-primary">
              {t("fields.scriptInDraft")}
            </p>
          ) : (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={document.script ?? NONE}
              options={[
                { value: NONE, label: t("fields.noScript") },
                ...scripts.map((one) => ({
                  value: one.name,
                  label: text(one.label),
                  description: one.description,
                })),
              ]}
              onChange={(next) => set("script", next === NONE ? undefined : next)}
            />
          )
        }
      </Field>
      {view === null || view.inputs.length === 0 ? null : (
        <Section title={t("inputs.title")} help={t("inputs.help")}>
          {view.inputs.map((input) => (
            <div key={input.name} className="flex flex-col gap-1">
              <InputRow
                input={input}
                document={document}
                kind={kind}
                onChange={(source) => set("inputs", withEntry(document.inputs, input.name, source))}
              />
              {errorOf(`inputs.${input.name}`)}
            </div>
          ))}
        </Section>
      )}
      {view === null || script === null || script.inputs.length === 0 ? null : (
        <Section
          title={t("scriptInputs.title")}
          help={t(isForm(view) ? "scriptInputs.helpForm" : "scriptInputs.helpView")}
        >
          {script.inputs.map((input) => (
            <Field
              key={input.name}
              label={text(input.label)}
              labelAside={
                <code className="font-mono text-mono-sm text-tertiary">{input.name}</code>
              }
              error={errorOf(`scriptInputs.${input.name}`)}
            >
              {(ids) => (
                <Select
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={document.scriptInputs?.[input.name] ?? NONE}
                  options={[
                    {
                      value: NONE,
                      label:
                        mapping[input.name] !== undefined
                          ? t("scriptInputs.sameName", { name: input.name })
                          : binding?.inputs?.[input.name] !== undefined
                            ? t("scriptInputs.target")
                            : t(
                                input.default === undefined
                                  ? "scriptInputs.nothing"
                                  : "scriptInputs.default",
                              ),
                    },
                    ...given
                      .filter((one) => assignable(one.type, input.type))
                      .map((one) => ({ value: one.name, label: one.name })),
                  ]}
                  onChange={(next) =>
                    set(
                      "scriptInputs",
                      withEntry(
                        document.scriptInputs,
                        input.name,
                        next === NONE ? undefined : next,
                      ),
                    )
                  }
                />
              )}
            </Field>
          ))}
        </Section>
      )}
    </div>
  )
}
