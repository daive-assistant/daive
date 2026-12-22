import { useAtomValue } from "@effect/atom-react"
import { ArrowUpRight, CircleCheck, RefreshCw, Shapes, Unlink, Unplug } from "lucide-react"
import { type ReactNode, useState } from "react"
import {
  type CatalogSchema,
  type CopyState,
  copiedFrom,
  copyOf,
  copyStateOf,
  detached,
  type FieldType,
  isListType,
  isRecordType,
  isRequiredField,
} from "../contracts/index.ts"
import { useT, useText } from "../i18n/react.tsx"
import { Badge, Banner, Button, Combobox, Dialog } from "../ui/index.ts"
import { namedSchemasAtom } from "./catalog.ts"
import { SdkWebMessages } from "./messages.ts"
import { usePluginName } from "./pluginName.ts"
import { hrefOf } from "./router.tsx"
import { useTypeWords } from "./typeWords.ts"

/** Whether a copy still says what its schema does, by an icon and its words. */
export const CopyStateBadge = ({ state }: { readonly state: CopyState }) => {
  const t = useT(SdkWebMessages)
  return state === "same" ? (
    <Badge tone="success" icon={CircleCheck}>
      {t("schemas.same")}
    </Badge>
  ) : state === "behind" ? (
    <Badge tone="waiting" icon={RefreshCw}>
      {t("schemas.behind")}
    </Badge>
  ) : (
    <Badge tone="neutral" icon={Unplug}>
      {t("schemas.gone")}
    </Badge>
  )
}

/** What is in a type, under its name: the fields of an object, the items of a list, the values. */
const Inside = ({
  type,
  depth,
}: {
  readonly type: FieldType
  readonly depth: number
}): ReactNode => {
  const t = useT(SdkWebMessages)
  const words = useTypeWords()
  if (isListType(type)) {
    const { list } = type
    return (
      <ul className={BRANCH}>
        <Line
          name={t("schemas.each")}
          plain
          type={list}
          words={words(list)}
          about={type.item?.description ?? type.item?.label}
          depth={depth}
        />
      </ul>
    )
  }
  if (isRecordType(type)) {
    const fields = Object.entries(type.record)
    if (fields.length === 0) {
      return <p className="text-small text-tertiary">{t("schemas.anyObject")}</p>
    }
    return (
      <ul className={BRANCH}>
        {fields.map(([name, field]) => {
          const about = Object.hasOwn(type.about ?? {}, name) ? type.about?.[name] : undefined
          return (
            <Line
              key={name}
              name={name}
              type={field}
              words={words(field)}
              optional={!isRequiredField(type, name)}
              about={about?.description ?? about?.label}
              depth={depth}
            />
          )
        })}
      </ul>
    )
  }
  if (typeof type === "object" && "choice" in type) {
    return (
      <span className="flex min-w-0 flex-wrap gap-1 py-0.5">
        {type.choice.map((one) => (
          <code
            key={one}
            className="max-w-full truncate rounded-sm bg-sunken px-1.5 py-px font-mono text-mono-sm text-secondary"
          >
            {one}
          </code>
        ))}
      </span>
    )
  }
  return null
}

const BRANCH = "flex min-w-0 flex-col gap-1.5"

const Line = ({
  name,
  plain = false,
  type,
  words,
  optional = false,
  about,
  depth,
}: {
  readonly name: string
  /** A word of Daive's, not a name of the schema's. */
  readonly plain?: boolean
  readonly type: FieldType
  readonly words: string
  readonly optional?: boolean
  readonly about: string | undefined
  readonly depth: number
}) => {
  const t = useT(SdkWebMessages)
  const holds = typeof type === "object" && !("target" in type)
  return (
    <li className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        {plain ? (
          <span className="text-small text-secondary">{name}</span>
        ) : (
          <code className="min-w-0 truncate font-mono text-mono-sm text-tint-violet-fg">
            {name}
          </code>
        )}
        <span className="text-small text-tertiary">
          {words}
          {optional ? `, ${t("schemas.optional")}` : ""}
        </span>
        {about === undefined || about === "" ? null : (
          <span className="min-w-0 text-small break-words text-secondary">{about}</span>
        )}
      </div>
      {holds && depth > 0 ? (
        <div className="mt-0.5 ml-1 border-l border-subtle pl-3">
          <Inside type={type} depth={depth - 1} />
        </div>
      ) : null}
    </li>
  )
}

/** A type to read: its fields with their types and what each is, whatever its depth, or to `depth`. */
export const TypeOutline = ({
  type,
  depth = Number.POSITIVE_INFINITY,
}: {
  readonly type: FieldType
  readonly depth?: number | undefined
}) => <Inside type={type} depth={depth} />

/**
 * A field that is a copy of a named schema: what it holds, to read, and how it stands to its
 * schema. Update takes what the schema says now; Detach makes it a type of its own, edited here.
 */
export const CopiedType = ({
  type,
  onChange,
}: {
  readonly type: FieldType
  readonly onChange: (type: FieldType) => void
}) => {
  const t = useT(SdkWebMessages)
  const words = useTypeWords()
  const schemas = useAtomValue(namedSchemasAtom)
  const schema = schemas.find((one) => one.name === copiedFrom(type))
  const state = copyStateOf(type, schemas)
  if (state === null) return null
  const label = words(type)
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would take a legend drawn above
    <div
      role="group"
      aria-label={t("schemas.copyOf", { schema: label })}
      data-testid="copied-type"
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-subtle bg-sunken p-3"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Shapes aria-hidden className="size-4 shrink-0 text-accent" />
        <span className="min-w-0 truncate text-small font-medium text-primary">
          {t("schemas.copyOf", { schema: label })}
        </span>
        {/* Before the catalog is read, nothing is known to be gone. */}
        {schemas.length === 0 ? null : <CopyStateBadge state={state} />}
        <span className="ml-auto flex items-center gap-1">
          {schema?.href === undefined ? null : (
            <Button variant="ghost" size="sm" icon={ArrowUpRight} href={hrefOf(schema.href)}>
              {t("schemas.open")}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            icon={Unlink}
            title={t("schemas.detachHint")}
            onClick={() => onChange(detached(type))}
          >
            {t("schemas.detach")}
          </Button>
        </span>
      </div>
      {state === "behind" && schema !== undefined ? (
        <Banner
          tone="waiting"
          icon={RefreshCw}
          actions={
            <Button variant="secondary" size="sm" onClick={() => onChange(copyOf(schema))}>
              {t("schemas.update")}
            </Button>
          }
        >
          {t("schemas.behindHelp")}
        </Banner>
      ) : state === "gone" && schemas.length > 0 ? (
        <p className="text-small text-secondary">{t("schemas.goneHelp")}</p>
      ) : null}
      <TypeOutline type={detached(type)} depth={2} />
    </div>
  )
}

/** Every schema that fits a field, searched by its label, its name, its plugin and its fields. */
export const SchemaDialog = ({
  schemas,
  onPick,
  onClose,
}: {
  readonly schemas: ReadonlyArray<CatalogSchema>
  readonly onPick: (schema: CatalogSchema) => void
  readonly onClose: () => void
}) => {
  const t = useT(SdkWebMessages)
  const show = useText()
  const pluginName = usePluginName()
  const [name, setName] = useState<string | null>(null)
  const picked = schemas.find((one) => one.name === name)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("schemas.pickTitle")}
      description={t("schemas.pickHelp")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("schemas.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={picked === undefined}
            onClick={() => {
              if (picked !== undefined) onPick(picked)
            }}
          >
            {t("schemas.use")}
          </Button>
        </>
      }
    >
      <div className="flex min-h-64 flex-col gap-4">
        <Combobox
          aria-label={t("schemas.pickTitle")}
          placeholder={t("schemas.search")}
          emptyText={t("schemas.noMatch")}
          value={name}
          onChange={setName}
          options={schemas.map((one) => ({
            value: one.name,
            label: one.of === null ? show(one.label) : `${show(one.of)}: ${show(one.label)}`,
            description: <span className="font-mono text-mono-sm">{one.name}</span>,
            meta: one.mine === true ? t("schemas.custom") : pluginName(one.plugin),
            icon: Shapes,
            keywords: [
              one.name,
              pluginName(one.plugin),
              ...(isRecordType(one.type) ? Object.keys(one.type.record) : []),
            ],
          }))}
        />
        {picked === undefined ? null : (
          <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-subtle bg-sunken p-3">
            {picked.description === "" ? null : (
              <p className="text-small text-secondary">{picked.description}</p>
            )}
            <TypeOutline type={picked.type} depth={2} />
          </div>
        )}
      </div>
    </Dialog>
  )
}
