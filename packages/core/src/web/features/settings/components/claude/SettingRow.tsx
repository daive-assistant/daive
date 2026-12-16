import { useT } from "@daive/sdk/i18n/react"
import {
  Badge,
  IconButton,
  InlineStatus,
  Input,
  ListField,
  PreferenceRow,
  SegmentedControl,
  Select,
  Switch,
} from "@daive/sdk/ui"
import { RotateCcw } from "lucide-react"
import { useId, useState } from "react"
import { MODELS } from "../../../sessions/index.ts"
import {
  isObject,
  isSet,
  type Json,
  patchAt,
  type SettingControl,
  type SettingSpec,
  switchOn,
  switchValue,
  TRISTATE,
  type Tristate,
  tristateOf,
  tristateValue,
  valueAt,
} from "../../model/claudeCatalog.ts"
import { CLAUDE_DEFAULT, choicesWith } from "../../model/claudeSettings.ts"
import { useClaudeLabels } from "./labels.ts"
import { ClaudeWebMessages } from "./messages.ts"
import { type Saved, useDraft, useImmediatePatch } from "./useClaudeSave.ts"

type ControlOf<K extends SettingControl["kind"]> = Extract<SettingControl, { kind: K }>

const sameText = (a: string, b: string) => a === b

/** A text or a number, saved when I leave the field or press Enter; empty removes the key. */
const TextControl = ({
  saved,
  label,
  placeholder,
  numeric,
  min,
  max,
  onSave,
}: {
  readonly saved: string
  readonly label: string
  readonly placeholder: string
  readonly numeric?: boolean
  readonly min?: number | undefined
  readonly max?: number | undefined
  readonly onSave: (value: string) => Promise<boolean>
}) => {
  const t = useT(ClaudeWebMessages)
  const [draft, setDraft] = useDraft(saved, sameText)
  const problem = (() => {
    if (!numeric || draft.trim() === "") return null
    if (!/^\d+$/.test(draft.trim())) return t("numberNotInteger")
    const n = Number(draft.trim())
    if (min !== undefined && n < min) return t("numberTooSmall", { min })
    if (max !== undefined && n > max) return t("numberTooBig", { max })
    return null
  })()
  const commit = () => {
    if (draft.trim() === saved || problem !== null) return
    void onSave(draft.trim())
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <div className={numeric ? "w-36" : "w-72"}>
        <Input
          aria-label={label}
          className="font-mono"
          inputMode={numeric ? "numeric" : undefined}
          placeholder={placeholder}
          value={draft}
          invalid={problem !== null}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit()
            if (event.key === "Escape") setDraft(saved)
          }}
        />
      </div>
      {problem === null ? null : <p className="text-small text-danger">{problem}</p>}
    </div>
  )
}

/** The control of a setting, wired to the file. */
const Control = ({
  saved,
  setting,
  send,
}: {
  readonly saved: Saved
  readonly setting: SettingSpec
  readonly send: (value: Json | null) => Promise<boolean>
}) => {
  const t = useT(ClaudeWebMessages)
  const labels = useClaudeLabels()
  const title = labels.title(setting)
  const value = valueAt(saved.document, setting.path)
  const control = setting.control
  const [pending, setPending] = useState<string | null>(null)
  const choose = async (next: string, write: Json | null) => {
    setPending(next)
    await send(write)
    setPending(null)
  }
  switch (control.kind) {
    case "switch":
      return (
        <Switch
          label={title}
          labelHidden
          checked={switchOn(saved.document, control, setting.path)}
          onChange={(checked) => void send(switchValue(control, checked))}
        />
      )
    case "flag":
      return (
        <Switch
          label={title}
          labelHidden
          checked={value === (control as ControlOf<"flag">).value}
          onChange={(checked) => void send(checked ? (control as ControlOf<"flag">).value : null)}
        />
      )
    case "tristate":
      return (
        <SegmentedControl<Tristate>
          size="sm"
          aria-label={title}
          value={(pending as Tristate | null) ?? tristateOf(value)}
          onChange={(next) => void choose(next, tristateValue(next))}
          options={TRISTATE.map((one) => ({
            value: one,
            label: t(one === "@default" ? "tri_default" : one === "on" ? "tri_on" : "tri_off"),
          }))}
        />
      )
    case "choice":
    case "model": {
      const current = typeof value === "string" ? value : CLAUDE_DEFAULT
      const known = control.kind === "model" ? MODELS.map((one) => one.value) : control.options
      const labelOf = (option: string) =>
        control.kind === "model"
          ? (MODELS.find((one) => one.value === option)?.label ?? option)
          : labels.option(setting.id, option)
      return (
        <Select<string>
          aria-label={title}
          className="w-64"
          value={pending ?? current}
          onChange={(next) => void choose(next, next === CLAUDE_DEFAULT ? null : next)}
          options={choicesWith(current, known).map((option) => ({
            value: option,
            label:
              option === CLAUDE_DEFAULT
                ? control.kind === "choice"
                  ? t("byDefault", { value: labelOf(control.fallback) })
                  : t("defaultChoice")
                : labelOf(option),
          }))}
        />
      )
    }
    case "text":
    case "number":
      return (
        <TextControl
          label={title}
          saved={typeof value === "string" || typeof value === "number" ? String(value) : ""}
          placeholder={control.placeholder}
          numeric={control.kind === "number"}
          min={control.kind === "number" ? control.min : undefined}
          max={control.kind === "number" ? control.max : undefined}
          onSave={(next) =>
            send(next === "" ? null : control.kind === "number" ? Number(next) : next)
          }
        />
      )
    case "command": {
      const line = isObject(value) && typeof value.command === "string" ? value.command : ""
      return (
        <TextControl
          label={title}
          saved={line}
          placeholder={control.placeholder}
          onSave={(next) =>
            send(
              next === ""
                ? null
                : { ...(isObject(value) ? value : {}), type: "command", command: next },
            )
          }
        />
      )
    }
    case "list":
      return (
        <ListField
          mono
          aria-label={title}
          className="w-full"
          placeholder={control.placeholder}
          value={Array.isArray(value) ? value.filter((one) => typeof one === "string") : []}
          onChange={(next) => void send(next.length === 0 ? null : [...next])}
        />
      )
  }
}

/**
 * A setting of the catalog: its title, what it does, its key as the file writes it, whether the
 * file sets it (and the way back to Claude Code's default), its control, saved at once.
 */
export const SettingRow = ({
  saved,
  setting,
}: {
  readonly saved: Saved
  readonly setting: SettingSpec
}) => {
  const t = useT(ClaudeWebMessages)
  const labels = useClaudeLabels()
  const id = useId()
  const { state, send } = useImmediatePatch(saved)
  const title = labels.title(setting)
  const set = isSet(saved.document, setting)
  const write = (value: Json | null) => send(patchAt(saved.document, setting.path, value))
  const below = setting.control.kind === "list"
  return (
    <PreferenceRow
      labelId={id}
      layout={below ? "below" : "side"}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {title}
          {set ? (
            <Badge tone="accent" variant="soft">
              {t("inFile")}
            </Badge>
          ) : null}
        </span>
      }
      description={labels.help(setting)}
      note={<code className="font-mono text-caption text-tertiary">{setting.path.join(".")}</code>}
      control={
        <div
          className={below ? "flex w-full flex-col gap-1" : "flex items-center justify-end gap-2"}
        >
          <InlineStatus state={state} />
          {set && !below ? (
            <IconButton
              icon={RotateCcw}
              size="sm"
              label={t("reset", { name: title })}
              onClick={() => void write(null)}
            />
          ) : null}
          <Control saved={saved} setting={setting} send={write} />
        </div>
      }
    />
  )
}
