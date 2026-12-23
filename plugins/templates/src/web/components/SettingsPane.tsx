import type { MyScript } from "@daive/plugin-scripts/shared"
import type { InputSpec } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, Field, Input, Select, Textarea } from "@daive/sdk/ui"
import { SchemaChanges, useTypeWords } from "@daive/sdk/web"
import { FileJson, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { TemplatesMessages } from "../../messages.ts"
import { mappingOf } from "../../shared/issues.ts"
import { isMarkdown, type TemplateFile } from "../../shared/template.ts"
import { type DescriptionChange, mappedData } from "../model/description.ts"

const NONE = "*"

const Group = ({
  title,
  help,
  children,
}: {
  readonly title: string
  readonly help: string
  readonly children: ReactNode
}) => (
  <section className="flex flex-col gap-3 border-t border-subtle pt-5">
    <header>
      <h3 className="text-body font-semibold text-primary">{title}</h3>
      <p className="text-small text-secondary">{help}</p>
    </header>
    {children}
  </section>
)

/** An input or an output, as `template.json` declares it. */
const SpecRow = ({
  label,
  name,
  type,
  onType,
}: {
  readonly label: string
  readonly name: string
  readonly type: InputSpec["type"]
  readonly onType: (type: InputSpec["type"]) => void
}) => {
  const typeWords = useTypeWords()
  return (
    <li className="flex flex-col gap-2 px-3 py-2">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1 truncate text-small text-primary">{label}</span>
        <code className="font-mono text-mono-sm text-secondary">{name}</code>
        <code className="max-w-40 truncate font-mono text-mono-sm text-tertiary">
          {typeWords(type)}
        </code>
      </div>
      <SchemaChanges type={type} onChange={onType} />
    </li>
  )
}

/**
 * `template.json` as a form: its words, the script that gives its data and what that script is
 * given. Its inputs are read here and written in the file; only that they still fit their schema is said here.
 */
export const SettingsPane = ({
  file,
  scripts,
  onChange,
  onType,
  onOpenFile,
}: {
  /** `null`: its text does not read. */
  readonly file: TemplateFile | null
  readonly scripts: ReadonlyArray<MyScript>
  readonly onChange: (change: DescriptionChange) => void
  /** The type of its input, or output, `index` is now `type`. */
  readonly onType: (side: "inputs" | "outputs", index: number, type: InputSpec["type"]) => void
  readonly onOpenFile: () => void
}) => {
  const t = useT(TemplatesMessages)
  const text = useText()
  const openFile = (
    <Button variant="secondary" size="sm" icon={FileJson} onClick={onOpenFile}>
      {t("settings.openFile")}
    </Button>
  )
  if (file === null) {
    return (
      <div className="p-5">
        <Banner tone="danger" icon={TriangleAlert} actions={openFile}>
          {t("settings.unreadable")}
        </Banner>
      </div>
    )
  }
  const markdown = isMarkdown(file)
  const named = file.data?.script
  const script = scripts.find((one) => one.name === named)
  const mapping = script === undefined ? {} : mappingOf(file, script)
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-5 px-5 pt-5 pb-12">
        <Field label={t("settings.label")}>
          {(ids) => (
            <Input
              id={ids.id}
              value={file.label}
              placeholder={t("settings.labelPlaceholder")}
              onChange={(event) => onChange({ label: event.target.value })}
            />
          )}
        </Field>
        <Field label={t("settings.description")} help={t("settings.descriptionHelp")}>
          {(ids) => (
            <Textarea
              id={ids.id}
              aria-describedby={ids.describedBy}
              autosize={{ minRows: 2, maxRows: 6 }}
              value={file.description}
              onChange={(event) => onChange({ description: event.target.value })}
            />
          )}
        </Field>
        <Group
          title={t("settings.data")}
          help={t(markdown ? "settings.dataHelpMarkdown" : "settings.dataHelp")}
        >
          <Select
            aria-label={t("settings.data")}
            value={named ?? NONE}
            options={[
              {
                value: NONE,
                label: t(markdown ? "settings.noScriptMarkdown" : "settings.noScript"),
              },
              ...scripts.map((one) => ({ value: one.name, label: text(one.label) })),
              ...(named === undefined || script !== undefined
                ? []
                : [{ value: named, label: t("settings.scriptGone", { name: named }) }]),
            ]}
            onChange={(value) => onChange({ data: value === NONE ? null : { script: value } })}
          />
          {script === undefined ? null : (
            <>
              <div className="flex flex-wrap items-center gap-1.5 text-small text-secondary">
                {script.outputs.length === 0 ? (
                  t(markdown ? "settings.givesNothingMarkdown" : "settings.givesNothing")
                ) : (
                  <>
                    {t("settings.gives")}
                    {script.outputs.map((one) => (
                      <code
                        key={one.name}
                        className="rounded-md bg-sunken px-1.5 py-0.5 font-mono text-mono-sm text-primary"
                      >
                        data.{one.name}
                      </code>
                    ))}
                  </>
                )}
              </div>
              {script.inputs.length === 0 ? null : (
                <div className="flex flex-col gap-2">
                  <p className="text-small font-medium text-primary">{t("settings.mapping")}</p>
                  <p className="text-small text-secondary">{t("settings.mappingHelp")}</p>
                  {script.inputs.map((one) => (
                    <div key={one.name} className="grid grid-cols-2 items-center gap-3">
                      <span className="truncate text-small text-primary">{text(one.label)}</span>
                      <Select
                        aria-label={text(one.label)}
                        size="sm"
                        value={mapping[one.name] ?? NONE}
                        options={[
                          { value: NONE, label: t("settings.mappingNone") },
                          ...file.inputs.map((input) => ({
                            value: input.name,
                            label: text(input.label),
                          })),
                        ]}
                        onChange={(from) =>
                          onChange({
                            data: mappedData(file, script, one.name, from === NONE ? null : from),
                          })
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </Group>
        <Group title={t("settings.inputs")} help={t("settings.inputsHelp")}>
          {file.inputs.length === 0 ? (
            <p className="text-small text-tertiary">{t("settings.inputsNone")}</p>
          ) : (
            <ul className="divide-y divide-subtle rounded-xl border border-default bg-raised">
              {file.inputs.map((one, index) => (
                <SpecRow
                  key={one.name}
                  label={text(one.label)}
                  name={one.name}
                  type={one.type}
                  onType={(type) => onType("inputs", index, type)}
                />
              ))}
            </ul>
          )}
          <div>{openFile}</div>
        </Group>
        <Group
          title={t("settings.outputs")}
          help={t(markdown ? "settings.outputsMarkdown" : "settings.outputsHelp")}
        >
          {markdown ? null : file.outputs === undefined ? (
            <p className="text-small text-tertiary">{t("settings.outputsNone")}</p>
          ) : (
            <ul className="divide-y divide-subtle rounded-xl border border-default bg-raised">
              {file.outputs.map((one, index) => (
                <SpecRow
                  key={one.name}
                  label={text(one.label)}
                  name={one.name}
                  type={one.type}
                  onType={(type) => onType("outputs", index, type)}
                />
              ))}
            </ul>
          )}
        </Group>
      </div>
    </div>
  )
}
