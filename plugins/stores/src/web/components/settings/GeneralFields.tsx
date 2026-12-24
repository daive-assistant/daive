import type { CatalogSchema, Issue } from "@daive/sdk/contracts"
import { issueText } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, ButtonColorPicker, Combobox, Field, IconPicker, Input } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { Plus } from "lucide-react"
import type { ReactNode } from "react"
import { StoresMessages } from "../../../messages.ts"
import { fieldLabel, itemTypeOf, type StoreDocument } from "../../../shared/store.ts"
import { DEFAULT_ICON } from "../../model/look.ts"
import { NEW_SCHEMA_ROUTE } from "../../routes.ts"

/** How many fields the help of a schema names. */
const NAMED = 6

export interface EditorProps {
  readonly document: StoreDocument
  readonly onChange: (document: StoreDocument) => void
  readonly issues: ReadonlyArray<Issue>
}

export const issueAt = (issues: ReadonlyArray<Issue>, at: string): ReactNode => {
  const found = issues.find((one) => one.at === at)
  return found === undefined ? undefined : <TextView text={issueText(found)} />
}

/** The schema that shapes the items: which one, and what its fields are. */
export const SchemaField = ({
  schemas,
  value,
  onChange,
  help,
  error,
}: {
  readonly schemas: ReadonlyArray<CatalogSchema>
  readonly value: string
  readonly onChange: (schema: CatalogSchema) => void
  readonly help: string
  readonly error?: ReactNode
}) => {
  const t = useT(StoresMessages)
  const text = useText()
  const labelOf = (name: string) => {
    const found = schemas.find((one) => one.name === name)
    return found === undefined ? name : text(found.label)
  }
  const chosen = schemas.find((one) => one.name === value)
  const type = chosen === undefined ? null : itemTypeOf(chosen.type)
  const fields = type === null ? [] : Object.keys(type.record).map((one) => fieldLabel(type, one))
  return (
    <Field
      label={t("fields.schema")}
      help={
        fields.length === 0
          ? help
          : t("fields.schemaHolds", {
              fields: fields.slice(0, NAMED).join(", "),
              more: Math.max(0, fields.length - NAMED),
            })
      }
      error={error}
      required
    >
      {(ids) => (
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1">
            <Combobox
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              placeholder={t("fields.schemaPick")}
              emptyText={t("fields.schemaNone")}
              options={schemas.map((one) => ({ value: one.name, label: text(one.label) }))}
              labelOf={labelOf}
              value={value === "" ? null : value}
              onChange={(name) => {
                const next = schemas.find((one) => one.name === name)
                if (next !== undefined) onChange(next)
              }}
            />
          </span>
          <Button icon={Plus} href={hrefOf(NEW_SCHEMA_ROUTE)}>
            {t("fields.schemaNew")}
          </Button>
        </span>
      )}
    </Field>
  )
}

/** What a store and its items are called, and how it looks. */
export const GeneralFields = ({ document, onChange, issues }: EditorProps) => {
  const t = useT(StoresMessages)
  const set = (change: Partial<StoreDocument>) => onChange({ ...document, ...change })
  return (
    <>
      <div className="grid gap-5 @xl:grid-cols-2">
        <Field label={t("fields.title")} required error={issueAt(issues, "title")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              invalid={ids.invalid}
              value={document.title}
              placeholder={t("fields.titleExample")}
              onChange={({ target }) => set({ title: target.value })}
            />
          )}
        </Field>
        <Field label={t("fields.singular")} help={t("fields.singularHelp")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={document.singular}
              placeholder={t("fields.singularExample")}
              onChange={({ target }) => set({ singular: target.value })}
            />
          )}
        </Field>
      </div>
      <Field label={t("fields.description")}>
        {(ids) => (
          <Input
            id={ids.id}
            value={document.description}
            placeholder={t("fields.descriptionExample")}
            onChange={({ target }) => set({ description: target.value })}
          />
        )}
      </Field>
      <div className="grid gap-5 @xl:grid-cols-2">
        <Field label={t("fields.icon")}>
          {(ids) => (
            <IconPicker
              id={ids.id}
              aria-labelledby={ids.labelId}
              value={document.icon ?? DEFAULT_ICON}
              onChange={(icon) => {
                const { icon: _gone, ...rest } = document
                onChange(icon === null ? rest : { ...rest, icon })
              }}
            />
          )}
        </Field>
        <Field label={t("fields.color")}>
          {(ids) => (
            <ButtonColorPicker
              id={ids.id}
              aria-labelledby={ids.labelId}
              value={document.color ?? null}
              onChange={(color) => {
                const { color: _gone, ...rest } = document
                onChange(color === null ? rest : { ...rest, color })
              }}
            />
          )}
        </Field>
      </div>
    </>
  )
}
