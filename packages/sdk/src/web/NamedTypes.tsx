import { useAtomValue } from "@effect/atom-react"
import {
  ArrowUpRight,
  Check,
  CircleCheck,
  RefreshCw,
  Shapes,
  TriangleAlert,
  Unlink,
  Unplug,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import {
  type CatalogSchema,
  changesSeen,
  checkedType,
  detached,
  type FieldType,
  followSchemas,
  isListType,
  isRecordType,
  isRequiredField,
  type LinkState,
  linkStateOf,
  schemaOf,
  type TypeChange,
} from "../contracts/index.ts"
import { useFormatters, useT, useText } from "../i18n/react.tsx"
import { Badge, Banner, Button, Combobox, Dialog, Tooltip } from "../ui/index.ts"
import { namedSchemasAtom, unfitUsesAtom } from "./catalog.ts"
import { SdkWebMessages } from "./messages.ts"
import { usePluginName } from "./pluginName.ts"
import { hrefOf } from "./router.tsx"
import { useTypeWords } from "./typeWords.ts"

/** How a reference stands to its schema, and whether what holds it still fits, by an icon and words. */
export const LinkStateBadge = ({
  state,
  fits = true,
}: {
  readonly state: LinkState
  /** `SchemaUse.fits`. */
  readonly fits?: boolean | undefined
}) => {
  const t = useT(SdkWebMessages)
  return !fits ? (
    <Badge tone="danger" icon={TriangleAlert}>
      {t("schemas.unfit")}
    </Badge>
  ) : state === "follows" ? (
    <Badge tone="success" icon={CircleCheck}>
      {t("schemas.follows")}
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

/** How many changes a list of them shows. */
const LISTED_CHANGES = 6

/** What changed in a schema since what uses it was last checked, a line each. */
export const TypeChanges = ({ changes }: { readonly changes: ReadonlyArray<TypeChange> }) => {
  const t = useT(SdkWebMessages)
  const f = useFormatters()
  const words = useTypeWords()
  const said = (one: TypeChange): string => {
    switch (one._tag) {
      case "Added":
        return t(one.required ? "changes.addedRequired" : "changes.addedOptional", {
          type: words(one.type),
        })
      case "Removed":
        return t("changes.removed")
      case "Required":
        return t(one.required ? "changes.required" : "changes.optional")
      case "Type":
        return t("changes.type", { from: words(one.from), to: words(one.to) })
      case "Values":
        return t("changes.values", { added: f.list(one.added), removed: f.list(one.removed) })
    }
  }
  return (
    <ul aria-label={t("changes.label")} className="flex min-w-0 flex-col gap-0.5">
      {changes.slice(0, LISTED_CHANGES).map((one) => (
        <li key={`${one.at} ${one._tag}`} className="min-w-0 break-words">
          {one.at === "" ? (
            t("changes.whole")
          ) : (
            <code className="font-mono text-mono-sm">{one.at}</code>
          )}
          {": "}
          {said(one)}
        </li>
      ))}
      {changes.length <= LISTED_CHANGES ? null : (
        <li>{t("changes.more", { count: changes.length - LISTED_CHANGES })}</li>
      )}
    </ul>
  )
}

/** The label of a schema by its whole name; the name itself when it is not there. */
export const useSchemaLabel = (): ((name: string) => string) => {
  const show = useText()
  const schemas = useAtomValue(namedSchemasAtom)
  return (name) => {
    const schema = schemas.find((one) => one.name === name)
    return schema === undefined ? name : show(schema.label)
  }
}

/**
 * On the row of an action: that a schema it uses changed and that the action no longer fits it, with
 * what changed. `holder` is a `SchemaUse.key` (`subjectKey` of an action). Nothing when all fits.
 */
export const SchemaFitBadge = ({ holder }: { readonly holder: string }) => {
  const labelOf = useSchemaLabel()
  const uses = useAtomValue(unfitUsesAtom).get(holder)
  if (uses === undefined) return null
  return (
    <Tooltip
      content={
        <span className="flex flex-col gap-1.5">
          {uses.map((use) => (
            <span key={`${use.schema} ${use.side} ${use.at}`} className="flex flex-col gap-0.5">
              <span className="font-medium">{labelOf(use.schema)}</span>
              <TypeChanges changes={use.changes} />
            </span>
          ))}
        </span>
      }
    >
      <span className="relative z-1 inline-flex" data-testid="schema-unfit">
        <LinkStateBadge state="follows" fits={false} />
      </span>
    </Tooltip>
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
 * What changed in the schemas `type` refers to since what holds it was last checked, and the gesture
 * that says it is right as it is now. Nothing when nothing changed.
 */
export const SchemaChanges = ({
  type,
  onChange,
}: {
  readonly type: FieldType
  readonly onChange: (type: FieldType) => void
}) => {
  const t = useT(SdkWebMessages)
  const changes = changesSeen(type)
  if (changes.length === 0) return null
  return (
    <Banner
      tone="waiting"
      icon={RefreshCw}
      actions={
        <Button
          variant="secondary"
          size="sm"
          icon={Check}
          onClick={() => onChange(checkedType(type))}
        >
          {t("schemas.check")}
        </Button>
      }
    >
      {t("schemas.changedHelp")}
      <TypeChanges changes={changes} />
    </Banner>
  )
}

/**
 * A field that refers to a named schema: what it holds now, to read, and what changed in the schema
 * since I last checked that this fits it. Mark as checked says that it does; Detach makes it a type
 * of its own, edited here.
 */
export const ReferencedType = ({
  type,
  onChange,
}: {
  readonly type: FieldType
  readonly onChange: (type: FieldType) => void
}) => {
  const t = useT(SdkWebMessages)
  const words = useTypeWords()
  const schemas = useAtomValue(namedSchemasAtom)
  const schema = schemas.find((one) => one.name === schemaOf(type))
  // What is not saved yet follows its schema too.
  const now = followSchemas(type, schemas)
  const state = linkStateOf(now, schemas)
  const changes = changesSeen(now)
  if (state === null) return null
  const label = t("schemas.follow", { schema: words(type) })
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would take a legend drawn above
    <div
      role="group"
      aria-label={label}
      data-testid="referenced-type"
      className="flex min-w-0 flex-col gap-2 rounded-lg border border-subtle bg-sunken p-3"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Shapes aria-hidden className="size-4 shrink-0 text-accent" />
        <span className="min-w-0 truncate text-small font-medium text-primary">{label}</span>
        {/* Before the catalog is read, nothing is known to be gone. */}
        {schemas.length === 0 || changes.length > 0 ? null : <LinkStateBadge state={state} />}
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
            onClick={() => onChange(detached(now))}
          >
            {t("schemas.detach")}
          </Button>
        </span>
      </div>
      <SchemaChanges type={now} onChange={onChange} />
      {schemas.length === 0 || state === "follows" ? null : (
        <p className="text-small text-secondary">
          {t(state === "gone" ? "schemas.goneHelp" : "schemas.behindHelp")}
        </p>
      )}
      <TypeOutline type={detached(now)} depth={2} />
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
