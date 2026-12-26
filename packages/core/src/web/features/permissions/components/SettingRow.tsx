import type { PluginSettingsState, SettingsField, Value } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { Button, Chip, InlineStatus, Select, Switch } from "@daive/sdk/ui"
import { hrefOf, usePluginName } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import type { ReactNode } from "react"
import { setSettingAtom } from "../data/permissions.ts"
import { PermissionsWebMessages } from "../messages.ts"
import { Locked, Row } from "./Row.tsx"
import { useChange } from "./useChange.tsx"

export interface SettingRowProps {
  readonly tab: PluginSettingsState
  readonly field: SettingsField
  readonly value: Value
}

/**
 * A setting of a plugin that says what it may do, saved as soon as I change it. An address I trust
 * is taken back here; adding one is on the plugin's page, which confirms it.
 */
export const SettingRow = ({ tab, field, value }: SettingRowProps) => {
  const t = useT(PermissionsWebMessages)
  const show = useText()
  const title = usePluginName()(tab.plugin)
  const save = useAtomSet(setSettingAtom(`${tab.plugin}.${field.name}`), {
    mode: "promiseExit",
  })
  const { state, pending, change } = useChange((next: Value) =>
    save({ plugin: tab.plugin, values: { [field.name]: next } }),
  )
  const route = `/settings/plugins/${tab.plugin}`
  const now = pending ?? value
  // A mode is named by what it is the mode of: its section ("Create with Claude").
  const label =
    field.type === "select" && field.section !== undefined
      ? `${show(field.section)}: ${show(field.label)}`
      : show(field.label)
  const origins = Array.isArray(now) ? now.filter((one) => typeof one === "string") : []

  const controlOf = (): ReactNode => {
    if (field.type === "toggle") {
      return tab.fixed.includes(field.name) ? (
        <Locked>{t(now === true ? "on" : "off")}</Locked>
      ) : (
        <Switch
          label={`${title}: ${label}`}
          labelHidden
          checked={now === true}
          pending={pending !== null}
          onChange={(next) => void change(next)}
        />
      )
    }
    if (field.type === "select") {
      const chosen = field.options.find((one) => one.value === now)
      return tab.fixed.includes(field.name) ? (
        <Locked>{chosen === undefined ? String(now) : show(chosen.label)}</Locked>
      ) : (
        <Select<string>
          aria-label={`${title}: ${label}`}
          size="sm"
          value={typeof now === "string" ? now : field.default}
          onChange={(next) => void change(next)}
          options={field.options.map((one) => ({ value: one.value, label: show(one.label) }))}
          className="w-44"
        />
      )
    }
    return (
      <Button size="sm" variant="secondary" href={hrefOf(route)}>
        {t("trustEdit")}
      </Button>
    )
  }

  return (
    <Row
      title={title}
      route={route}
      description={
        <span className="flex flex-col gap-1.5">
          <span>
            {label}
            {field.type !== "origins" && tab.fixed.includes(field.name) ? (
              <>. {t("fixed")}</>
            ) : null}
          </span>
          {field.type !== "origins" ? null : origins.length === 0 ? (
            <span className="text-tertiary">{t("trustNone")}</span>
          ) : (
            <span className="flex flex-wrap gap-1.5">
              {origins.map((origin) => (
                <Chip
                  key={origin}
                  mono
                  onRemove={() => void change(origins.filter((one) => one !== origin))}
                  removeLabel={t("trustRemove", { origin })}
                >
                  {origin}
                </Chip>
              ))}
            </span>
          )}
        </span>
      }
      control={
        <>
          <InlineStatus state={state} />
          {controlOf()}
        </>
      }
    />
  )
}
