import { type Effects, effectsHelpText, effectsText, withButtonFile } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Field, Input, RadioGroup, Switch } from "@daive/sdk/ui"
import { ButtonLookField } from "@daive/sdk/web"
import { ScriptMessages } from "../../../messages.ts"
import { SCRIPT_LIMITS } from "../../../shared/script.ts"
import type { PaneProps } from "./shared.tsx"

const EFFECTS: ReadonlyArray<Effects> = ["read", "local", "external"]

/**
 * Identity: the name of its folder, a title for the menus, what it does, and the button that
 * offers it when it is recommended on a target.
 */
export const IdentityPane = ({
  draft,
  change,
  errorAt,
  showName = true,
}: PaneProps & {
  /** A new script is named when it is first saved: no name field before. */
  readonly showName?: boolean
}) => {
  const t = useT(ScriptMessages)
  const { file } = draft
  return (
    <div className="flex flex-col gap-5">
      {showName ? (
        <Field label={t("editor.name")} help={t("editor.nameHelp")} error={errorAt("name")}>
          {(ids) => (
            // Its folder before, its slash after, in the field's frame.
            <div
              data-invalid={ids.invalid ? "" : undefined}
              className="flex h-10 items-center overflow-hidden rounded-lg border border-field-line bg-field font-mono text-body transition-[border-color,box-shadow] duration-fast focus-within:border-focus focus-within:ring-4 focus-within:ring-focus/15 data-invalid:border-danger-line"
            >
              <span className="flex h-full items-center border-r border-subtle bg-sunken/60 px-3 text-tertiary select-none">
                scripts/
              </span>
              <input
                id={ids.id}
                aria-describedby={ids.describedBy}
                aria-invalid={ids.invalid ? true : undefined}
                className="h-full min-w-0 flex-1 bg-transparent px-3 text-primary outline-hidden placeholder:text-disabled"
                value={draft.name}
                placeholder="ready-for-review"
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => {
                  // Spaces become dashes as I type.
                  const name = event.target.value.replace(/\s/g, "-")
                  change((current) => ({ ...current, name }))
                }}
              />
              <span className="flex h-full items-center border-l border-subtle bg-sunken/60 px-3 text-tertiary select-none">
                /
              </span>
            </div>
          )}
        </Field>
      ) : null}
      <Field label={t("editor.titleLabel")} help={t("editor.titleHelp")} error={errorAt("title")}>
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={file.title ?? ""}
            onChange={(event) => {
              const title = event.target.value
              change((current) => {
                const { title: _, ...rest } = current.file
                return { ...current, file: title === "" ? rest : { ...rest, title } }
              })
            }}
          />
        )}
      </Field>
      <Field
        label={t("editor.descriptionLabel")}
        help={t("editor.descriptionHelp")}
        error={errorAt("description")}
      >
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            value={file.description}
            onChange={(event) => {
              const description = event.target.value
              change((current) => ({ ...current, file: { ...current.file, description } }))
            }}
          />
        )}
      </Field>
      <ButtonLookField
        value={file.button}
        name={file.title === undefined || file.title.trim() === "" ? draft.name : file.title}
        onChange={(button) =>
          change((current) => ({ ...current, file: withButtonFile(current.file, button) }))
        }
      />
      {errorAt("button") === undefined ? null : (
        <p className="text-small text-danger">{errorAt("button")}</p>
      )}
    </div>
  )
}

/** Running: what it touches, its time limit, and whether it runs apart. */
export const RunPane = ({ draft, change, errorAt }: PaneProps) => {
  const t = useT(ScriptMessages)
  const text = useText()
  const { file } = draft
  return (
    <div className="flex flex-col gap-5">
      <Field label={t("editor.effects")} error={errorAt("effects")}>
        {(ids) => (
          <RadioGroup
            aria-labelledby={ids.labelId}
            variant="cards"
            columns={3}
            value={file.effects}
            onChange={(effects) =>
              change((current) => ({ ...current, file: { ...current.file, effects } }))
            }
            options={EFFECTS.map((effects) => ({
              value: effects,
              label: text(effectsText(effects)),
              description: text(effectsHelpText(effects)),
            }))}
          />
        )}
      </Field>
      <Field
        label={t("editor.timeout")}
        help={t("editor.timeoutHelp", { seconds: SCRIPT_LIMITS.defaultTimeoutSeconds })}
        error={errorAt("timeout")}
      >
        {(ids) => (
          <div className="w-32">
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              type="number"
              min={1}
              max={SCRIPT_LIMITS.maxTimeoutSeconds}
              inputMode="numeric"
              placeholder={String(SCRIPT_LIMITS.defaultTimeoutSeconds)}
              trailing={<span className="text-caption text-tertiary">{t("editor.seconds")}</span>}
              value={file.timeout ?? ""}
              onChange={(event) => {
                const seconds = Number.parseInt(event.target.value, 10)
                change((current) => {
                  const { timeout: _, ...rest } = current.file
                  return {
                    ...current,
                    file:
                      Number.isNaN(seconds) || seconds < 1
                        ? rest
                        : { ...rest, timeout: Math.min(seconds, SCRIPT_LIMITS.maxTimeoutSeconds) },
                  }
                })
              }}
            />
          </div>
        )}
      </Field>
      <Switch
        checked={file.isolated === true}
        label={t("editor.isolated")}
        description={t("editor.isolatedHelp")}
        onChange={(isolated) =>
          change((current) => {
            const { isolated: _, ...rest } = current.file
            return { ...current, file: isolated ? { ...rest, isolated: true } : rest }
          })
        }
      />
    </div>
  )
}
