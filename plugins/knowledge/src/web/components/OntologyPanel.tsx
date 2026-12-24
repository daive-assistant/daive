import { type Issue, issueText } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Combobox, Field, IconButton, Input, IssueList, Textarea } from "@daive/sdk/ui"
import { catalogValueAtom, SpecsEditor, useTargetKindIcon } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Plus, Trash2, X } from "lucide-react"
import { type ReactNode, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import {
  isOfTools,
  type Ontology,
  type OntologyRelation,
  type OntologyType,
  RESERVED_FIELDS,
} from "../../shared/index.ts"
import {
  addField,
  comesFrom,
  type Draft,
  has,
  nameOf,
  type Picked,
  remove,
  rename,
  setRelation,
  setType,
} from "../model/ontology.ts"
import { useTypeLook } from "./looks.tsx"
import { useNames } from "./useNames.ts"

/** What an edit of the panel is: the draft of then, changed. */
export type Edit = (change: (now: Draft) => Draft) => void

const errorAt = (issues: ReadonlyArray<Issue>, at: string): ReactNode => {
  const issue = issues.find((one) => one.at === at)
  return issue === undefined ? undefined : <TextView text={issueText(issue)} />
}

/**
 * The name of what is picked: as I type it, then as Neo4j takes it once I leave the field. A name
 * something has, or none, leaves the one it had.
 */
const NameField = ({
  picked,
  document,
  issues,
  onRename,
}: {
  readonly picked: Picked
  readonly document: Ontology
  readonly issues: ReadonlyArray<Issue>
  readonly onRename: (name: string) => void
}) => {
  const t = useT(KnowledgeMessages)
  const { what, name } = picked
  const [typed, setTyped] = useState<string | null>(null)
  const next = typed === null ? name : nameOf(what, typed)
  const isTaken = next !== name && has(document, { what, name: next })
  const commit = () => {
    setTyped(null)
    if (typed !== null && next !== "" && next !== name && !isTaken) onRename(next)
  }
  return (
    <Field
      label={t("panel.name")}
      help={
        typed !== null && next !== "" && next !== typed
          ? t("panel.nameBecomes", { name: next })
          : t(what === "type" ? "panel.typeNameHelp" : "panel.relationNameHelp")
      }
      error={isTaken ? t("panel.nameTaken", { name: next }) : errorAt(issues, "name")}
    >
      {(ids) => (
        <Input
          id={ids.id}
          aria-describedby={ids.describedBy}
          invalid={ids.invalid}
          className="font-mono"
          value={typed ?? name}
          onChange={(event) => setTyped(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              commit()
            }
          }}
        />
      )}
    </Field>
  )
}

const DescriptionField = ({
  value,
  help,
  issues,
  onChange,
}: {
  readonly value: string
  readonly help: string
  readonly issues: ReadonlyArray<Issue>
  readonly onChange: (value: string) => void
}) => {
  const t = useT(KnowledgeMessages)
  return (
    <Field label={t("panel.description")} help={help} error={errorAt(issues, "description")}>
      {(ids) => (
        <Textarea
          id={ids.id}
          aria-describedby={ids.describedBy}
          invalid={ids.invalid}
          autosize={{ minRows: 2, maxRows: 6 }}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  )
}

/** The kinds of my tools a type comes from; one that this project has no plugin for stays, named. */
const FromField = ({
  type,
  ontology,
  issues,
  onChange,
}: {
  readonly type: OntologyType
  readonly ontology: Ontology
  readonly issues: ReadonlyArray<Issue>
  readonly onChange: (kinds: ReadonlyArray<string>) => void
}) => {
  const t = useT(KnowledgeMessages)
  const names = useNames()
  const text = useText()
  const iconOf = useTargetKindIcon()
  const catalog = useAtomValue(catalogValueAtom)
  const kinds = catalog?.targetKinds ?? []
  const gone =
    catalog === null
      ? []
      : (type.from ?? []).filter((kind) => !kinds.some((one) => one.kind === kind))
  return (
    <Field
      label={t("panel.from")}
      help={t("panel.fromHelp")}
      error={errorAt(issues, "from")}
      warning={gone.length === 0 ? undefined : t("panel.fromGone", { kinds: names(gone) })}
    >
      {(ids) => (
        <Combobox<string>
          multiple
          id={ids.id}
          aria-describedby={ids.describedBy}
          invalid={ids.invalid}
          placeholder={t("panel.fromPick")}
          value={type.from ?? []}
          onChange={onChange}
          options={kinds.map(({ kind, plural }) => {
            const taken = ontology.types.find(
              (one) => one.name !== type.name && one.from?.includes(kind),
            )
            return {
              value: kind,
              label: text(plural),
              meta: kind,
              icon: iconOf(kind),
              disabledReason:
                taken === undefined ? undefined : t("panel.kindTaken", { type: taken.name }),
            }
          })}
        />
      )}
    </Field>
  )
}

const TypePanel = ({
  type,
  ontology,
  issues,
  place,
  onEdit,
}: {
  readonly type: OntologyType
  readonly ontology: Ontology
  readonly issues: ReadonlyArray<Issue>
  readonly place: string
  readonly onEdit: Edit
}) => {
  const t = useT(KnowledgeMessages)
  const fields = type.fields ?? []
  const change = (next: (one: OntologyType) => OntologyType) =>
    onEdit((now) => setType(now, type.name, next))
  return (
    <>
      <DescriptionField
        value={type.description}
        help={t("panel.typeHelp")}
        issues={issues}
        onChange={(description) => change((one) => ({ ...one, description }))}
      />
      <FromField
        type={type}
        ontology={ontology}
        issues={issues}
        onChange={(kinds) => change((one) => comesFrom(one, kinds))}
      />
      {isOfTools(type) && fields.length === 0 ? null : (
        <section aria-label={t("panel.fields")} className="flex min-w-0 flex-col gap-2">
          <h3 className="text-body font-medium text-primary">{t("panel.fields")}</h3>
          <p className="text-small text-secondary">{t("panel.fieldsHelp")}</p>
          <IssueList
            issues={issues
              .filter((one) => one.at === "fields")
              .map((issue, i) => <TextView key={i} text={issueText(issue)} />)}
          />
          <SpecsEditor
            kind="outputs"
            place={`${place}:${type.name}`}
            specs={fields}
            issues={issues}
            at="fields"
            reserved={RESERVED_FIELDS}
            add={
              <Button
                size="sm"
                icon={Plus}
                className="w-fit"
                onClick={() => change((one) => addField(one))}
              >
                {t("panel.addField")}
              </Button>
            }
            onChange={(next) =>
              change(({ fields: _fields, ...one }) =>
                next.length === 0 ? one : { ...one, fields: next },
              )
            }
          />
        </section>
      )}
    </>
  )
}

const RelationPanel = ({
  relation,
  ontology,
  issues,
  onEdit,
}: {
  readonly relation: OntologyRelation
  readonly ontology: Ontology
  readonly issues: ReadonlyArray<Issue>
  readonly onEdit: Edit
}) => {
  const t = useT(KnowledgeMessages)
  const lookOf = useTypeLook(ontology)
  const change = (more: Partial<OntologyRelation>) =>
    onEdit((now) => setRelation(now, relation.name, (one) => ({ ...one, ...more })))
  const endField = (side: "from" | "to") => (
    <Field
      label={t(side === "from" ? "panel.relationFrom" : "panel.relationTo")}
      error={errorAt(issues, side)}
    >
      {(ids) => (
        <Combobox<string>
          multiple
          id={ids.id}
          aria-describedby={ids.describedBy}
          invalid={ids.invalid}
          placeholder={t("panel.typesPick")}
          value={relation[side]}
          onChange={(names) => change({ [side]: names })}
          options={ontology.types.map((one) => ({
            value: one.name,
            label: one.name,
            icon: lookOf(one.name).icon,
          }))}
        />
      )}
    </Field>
  )
  return (
    <>
      <DescriptionField
        value={relation.description}
        help={t("panel.relationHelp")}
        issues={issues}
        onChange={(description) => change({ description })}
      />
      {endField("from")}
      {endField("to")}
    </>
  )
}

/** What is picked in the drawing, to edit: a type with its fields, or a relation with its ends. */
export const OntologyPanel = ({
  picked,
  document,
  issues,
  place,
  onEdit,
  onPick,
}: {
  readonly picked: Picked
  readonly document: Ontology
  /** Of what is picked, their places from it on. */
  readonly issues: ReadonlyArray<Issue>
  /** Where what does not read yet is kept, one per editor. */
  readonly place: string
  readonly onEdit: Edit
  readonly onPick: (picked: Picked | null) => void
}) => {
  const t = useT(KnowledgeMessages)
  const type =
    picked.what === "type" ? document.types.find((one) => one.name === picked.name) : undefined
  const relation =
    picked.what === "relation"
      ? document.relations.find((one) => one.name === picked.name)
      : undefined
  if (type === undefined && relation === undefined) return null
  return (
    <section
      aria-label={t("panel.label", { name: picked.name })}
      data-panel={picked.name}
      className="flex min-w-0 flex-col gap-5 rounded-xl border border-default bg-raised p-4"
    >
      <header className="flex min-w-0 items-center justify-between gap-2">
        <h2 className="truncate text-body font-medium text-primary">
          {t(picked.what === "type" ? "panel.type" : "panel.relation")}
        </h2>
        <IconButton size="sm" icon={X} label={t("close")} onClick={() => onPick(null)} />
      </header>
      <NameField
        key={picked.what}
        picked={picked}
        document={document}
        issues={issues}
        onRename={(name) => {
          onEdit((now) => rename(now, picked, name))
          onPick({ ...picked, name })
        }}
      />
      {type !== undefined ? (
        <TypePanel type={type} ontology={document} issues={issues} place={place} onEdit={onEdit} />
      ) : relation !== undefined ? (
        <RelationPanel relation={relation} ontology={document} issues={issues} onEdit={onEdit} />
      ) : null}
      <div>
        <Button
          size="sm"
          variant="danger"
          icon={Trash2}
          onClick={() => {
            onEdit((now) => remove(now, picked))
            onPick(null)
          }}
        >
          {t(picked.what === "type" ? "panel.removeType" : "panel.removeRelation")}
        </Button>
      </div>
    </section>
  )
}
