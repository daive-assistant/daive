import {
  type FieldType,
  isListType,
  isRecordType,
  issueText,
  type SchemaUse,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, JsonField, KindIcon, PreviewCard } from "@daive/sdk/ui"
import {
  hrefOf,
  LinkStateBadge,
  readValue,
  sampleValueOf,
  schemaUsesAtom,
  TypeChanges,
  unfitUsesAtom,
  useSchemaLabel,
  useSubjectLook,
  useTypeWords,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import {
  Braces,
  FlaskConical,
  Link2,
  List,
  ListChecks,
  RotateCcw,
  Shapes,
  TriangleAlert,
  Variable,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { SchemasWebMessages } from "../messages.ts"
import { glanceOf, type Holder, holdersOf } from "../model/list.ts"

/** The icon of a schema: an object, a list or a choice. */
export const SchemaIcon = ({
  type,
  mine,
  size = 32,
}: {
  readonly type: FieldType | null
  readonly mine: boolean
  readonly size?: 24 | 32 | 36 | undefined
}) => {
  const words = useTypeWords()
  const icon =
    type === null ? Shapes : isListType(type) ? List : isRecordType(type) ? Braces : ListChecks
  return (
    <KindIcon
      icon={icon}
      tint={mine ? "violet" : "sky"}
      size={size}
      label={type === null ? "" : words(type)}
    />
  )
}

/** What a type holds, at a glance: its first fields with their types, or its first values. */
export const TypeGlance = ({ type }: { readonly type: FieldType }) => {
  const t = useT(SchemasWebMessages)
  const words = useTypeWords()
  const { parts, more } = glanceOf(type)
  if (parts.length === 0) return <span className="text-caption text-tertiary">{words(type)}</span>
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1">
      {parts.map(({ name, type: field }) => (
        <span
          key={name}
          className="inline-flex max-w-full min-w-0 items-baseline gap-1.5 rounded-md bg-sunken px-1.5 py-0.5"
        >
          <code className="truncate font-mono text-mono-sm text-primary">{name}</code>
          {field === null ? null : (
            <span className="shrink-0 text-caption text-tertiary">{words(field)}</span>
          )}
        </span>
      ))}
      {more === 0 ? null : (
        <span className="px-1 text-caption text-tertiary">{t("list.more", { count: more })}</span>
      )}
    </span>
  )
}

const NO_USE: ReadonlyArray<SchemaUse> = []

/** Where the schema `name` (whole) is used. */
export const useUses = (name: string): ReadonlyArray<SchemaUse> =>
  useAtomValue(schemaUsesAtom).get(name) ?? NO_USE

/** An example of the type, to change: what a value may be, and what the schema refuses. */
export const TryValue = ({ type }: { readonly type: FieldType }) => {
  const t = useT(SchemasWebMessages)
  const example = JSON.stringify(sampleValueOf(type), null, 2)
  const [mine, setMine] = useState<string | null>(null)
  const text = mine ?? example
  const read = readValue(text, type)
  const nothing = isRecordType(type) && Object.keys(type.record).length === 0
  return (
    <PreviewCard title={t("try.title")} icon={FlaskConical}>
      {nothing ? (
        <p className="text-small text-secondary">{t("try.nothing")}</p>
      ) : (
        <div className="flex min-w-0 flex-col gap-3" data-testid="schema-try">
          <p className="text-small text-secondary">{t("try.help")}</p>
          <JsonField
            aria-label={t("try.label")}
            value={text}
            onChange={(next) => setMine(next === example ? null : next)}
            minLines={6}
            fine={t("try.fine")}
            problems={
              read._tag === "Problems"
                ? read.problems.map(({ line, issue }) => ({
                    line,
                    at: issue.at,
                    words: <TextView text={issueText(issue)} />,
                  }))
                : []
            }
          />
          {mine === null ? null : (
            <Button
              variant="ghost"
              size="sm"
              icon={RotateCcw}
              className="self-start"
              onClick={() => setMine(null)}
            >
              {t("try.reset")}
            </Button>
          )}
        </div>
      )}
    </PreviewCard>
  )
}

/** One holder of references, a link to where I edit it: where they are, and what changed since. */
const HolderRow = ({
  holder: { use, places, state, fits },
  named,
}: {
  readonly holder: Holder
  /** Whether each place says which schema it refers to. */
  readonly named: boolean
}) => {
  const t = useT(SchemasWebMessages)
  const show = useText()
  const lookOf = useSubjectLook()
  const labelOf = useSchemaLabel()
  const look =
    use.holder._tag === "Action"
      ? lookOf(use.holder.subject)
      : { icon: use.holder._tag === "Variable" ? Variable : Shapes, tint: "violet" as const }
  const placeOf = ({ side, at, schema }: SchemaUse): string => {
    const place = at === "" ? t("uses.whole") : t(`uses.${side}`, { at })
    return named ? t("uses.of", { schema: labelOf(schema), place }) : place
  }
  const inside: ReactNode = (
    <>
      <KindIcon icon={look.icon} tint={look.tint} size={24} label="" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate text-small font-medium text-primary">
            {show(use.label)}
          </span>
          <LinkStateBadge state={state} fits={fits} />
        </div>
        {places.map((place) => (
          <div
            key={`${place.schema} ${place.side} ${place.at}`}
            className="min-w-0 text-caption break-words text-tertiary"
          >
            {placeOf(place)}
            {place.changes.length > 0 ? (
              <div className="text-secondary">
                <TypeChanges changes={place.changes} />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </>
  )
  const box = "flex min-w-0 items-start gap-2.5 rounded-lg px-2 py-2"
  return (
    <li>
      {use.href === null ? (
        <div className={box}>{inside}</div>
      ) : (
        <a
          href={hrefOf(use.href)}
          className={`${box} hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus`}
        >
          {inside}
        </a>
      )}
    </li>
  )
}

/** What uses the schema, what no longer fits it first, each a link to where I edit it. */
export const UsedBy = ({ uses }: { readonly uses: ReadonlyArray<SchemaUse> }) => {
  const t = useT(SchemasWebMessages)
  const holders = holdersOf(uses)
  return (
    <PreviewCard title={t("uses.title")} icon={Link2}>
      {holders.length === 0 ? (
        <p className="text-small text-secondary">{t("uses.none")}</p>
      ) : (
        <div className="flex flex-col gap-3" data-testid="schema-uses">
          <ul className="-mx-2 flex flex-col">
            {holders.map((holder) => (
              <HolderRow key={holder.use.key} holder={holder} named={false} />
            ))}
          </ul>
          <p className="text-caption text-tertiary">{t("uses.help")}</p>
        </div>
      )}
    </PreviewCard>
  )
}

/**
 * Every action of the project that no longer fits a schema it uses, since that schema changed.
 * Nothing when all fits.
 */
export const NoLongerFits = () => {
  const t = useT(SchemasWebMessages)
  const holders = holdersOf([...useAtomValue(unfitUsesAtom).values()].flat())
  if (holders.length === 0) return null
  return (
    <PreviewCard title={t("unfit.title", { count: holders.length })} icon={TriangleAlert}>
      <div className="flex flex-col gap-3" data-testid="schemas-unfit">
        <p className="text-small text-secondary">{t("unfit.help")}</p>
        <ul className="-mx-2 flex flex-col">
          {holders.map((holder) => (
            <HolderRow key={holder.use.key} holder={holder} named />
          ))}
        </ul>
      </div>
    </PreviewCard>
  )
}

/** What I edit or read, and beside it (under it when there is no room) its value and its uses. */
export const SchemaColumns = ({
  children,
  aside,
}: {
  readonly children: ReactNode
  readonly aside: ReactNode
}) => (
  <div className="grid min-w-0 items-start gap-6 @[900px]:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
    <div className="flex min-w-0 flex-col gap-5">{children}</div>
    <aside className="flex min-w-0 flex-col gap-5 @[900px]:sticky @[900px]:top-0">{aside}</aside>
  </div>
)
