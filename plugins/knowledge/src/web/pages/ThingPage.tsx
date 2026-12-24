import { issueText, pageField, type Value } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Chip,
  ConfirmDialog,
  DataList,
  EmptyState,
  ErrorState,
  IconButton,
  Page,
  PageHeader,
  PageNotFound,
  Section,
  SkeletonText,
  toast,
} from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import {
  ActionsMenu,
  causeTextOf,
  hrefOf,
  navigate,
  type PageProps,
  TargetChip,
  usePageContext,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { type Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  CircleCheck,
  ExternalLink,
  GitCompareArrows,
  Link2,
  Pencil,
  SearchX,
  Trash2,
  TriangleAlert,
  Waypoints,
} from "lucide-react"
import { type ReactNode, useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import {
  type Ontology,
  PLUGIN_ID,
  type Thing,
  type ThingPage as ThingView,
  typeNamed,
} from "../../shared/index.ts"
import { BasePage } from "../components/BasePage.tsx"
import { LinkDialog } from "../components/LinkDialog.tsx"
import { By, OutsideBadge, TypeIcon, useTypeLook } from "../components/looks.tsx"
import { ProofView } from "../components/ProofView.tsx"
import { RelationLine, Relations } from "../components/Relations.tsx"
import { ThingForm } from "../components/ThingForm.tsx"
import { ThingGraph } from "../components/ThingGraph.tsx"
import { removeThingAtom, thingAtom, thingFormAtom } from "../data/knowledge.ts"
import { HOME_ROUTE, THINGS_ROUTE, thingsRoute } from "../model/addresses.ts"
import { contradictionsOf, draftOf, groupsOf, straysOf } from "../model/thing.ts"

/** A value of a field, in words. */
const useValue = () => {
  const t = useT(KnowledgeMessages)
  const say = (value: Value): string =>
    value === true
      ? t("yes")
      : value === false
        ? t("no")
        : Array.isArray(value)
          ? value.map(say).join(", ")
          : typeof value === "object" && value !== null
            ? JSON.stringify(value)
            : String(value ?? "")
  return say
}

/** The fields of a thing, those the ontology no longer has said so. */
const Fields = ({ thing, ontology }: { readonly thing: Thing; readonly ontology: Ontology }) => {
  const t = useT(KnowledgeMessages)
  const text = useText()
  const say = useValue()
  const type = typeNamed(ontology, thing.type)
  const strays = straysOf(type, thing.fields)
  const known = (type?.fields ?? []).filter((one) => Object.hasOwn(thing.fields, one.name))
  if (known.length + strays.length === 0) return null
  return (
    <DataList
      items={[
        ...known.map(({ name, label }) => ({
          id: name,
          key: text(label),
          value: say(thing.fields[name] ?? null),
        })),
        ...strays.map((name) => ({
          id: name,
          key: name,
          value: say(thing.fields[name] ?? null),
          source: <Chip tone="waiting">{t("thing.stray")}</Chip>,
        })),
      ]}
    />
  )
}

/** Something the editor opens on, or that is read, with all there is around it. */
const ThingBody = ({
  view,
  ontology,
}: {
  readonly view: ThingView
  readonly ontology: Ontology
}) => {
  const t = useT(KnowledgeMessages)
  const lookOf = useTypeLook(ontology)
  const { thing } = view
  const place = `thing:${thing.id}`
  const isKept = useAtomValue(thingFormAtom(place)) !== null
  const [editing, setEditing] = useState(isKept)
  const [linking, setLinking] = useState(false)
  const [removing, setRemoving] = useState(false)
  const remove = useAtomSet(removeThingAtom, { mode: "promiseExit" })
  // What I wrote of a type that comes from a tool since then is still mine to put in another.
  const isTools = thing.target !== null
  const target = thing.target === null ? null : { kind: thing.target.kind, id: thing.target.id }
  const groups = groupsOf(view)
  const contradictions = contradictionsOf(view)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: {
      page: pageField.technical("thing"),
      thing: pageField.technical(thing.id),
      type: pageField.reference(thing.type),
      title: pageField.written(thing.title),
    },
  })
  const group = KnowledgeMessages.text("title")
  useShortcut(
    {
      id: `${PLUGIN_ID}.thing.edit`,
      keys: ["e"],
      scope: "target",
      group,
      label: KnowledgeMessages.text("thing.edit"),
      run: () => {
        if (!isTools) setEditing(true)
      },
    },
    [isTools],
  )
  useShortcut(
    {
      id: `${PLUGIN_ID}.thing.link`,
      keys: ["l"],
      scope: "target",
      group,
      label: KnowledgeMessages.text("thing.link"),
      run: () => setLinking(true),
    },
    [],
  )
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={thing.title}
          documentTitle={thing.title}
          breadcrumb={[
            { label: t("title"), href: hrefOf(HOME_ROUTE) },
            { label: thing.type, href: hrefOf(thingsRoute({ type: thing.type })) },
          ]}
          leading={<TypeIcon look={lookOf(thing.type)} name={thing.type} size={36} />}
          chips={
            <>
              {target === null ? null : (
                <TargetChip
                  target={target}
                  {...(thing.label === null ? {} : { label: thing.label })}
                />
              )}
              {thing.target?.state == null ? null : <Chip>{thing.target.state}</Chip>}
              {thing.target?.tags.map((tag) => (
                <Chip key={tag}>{tag}</Chip>
              ))}
              <span className="text-small text-secondary">
                <By by={thing.proof.by} />
              </span>
              <OutsideBadge proof={thing.proof} />
            </>
          }
          actions={
            <>
              <Button size="sm" icon={Link2} shortcut="l" onClick={() => setLinking(true)}>
                {t("thing.link")}
              </Button>
              {isTools ? (
                <>
                  {thing.target?.url == null ? null : (
                    <Button
                      size="sm"
                      icon={ExternalLink}
                      href={thing.target.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t("thing.openInTool")}
                    </Button>
                  )}
                  {target === null ? null : <ActionsMenu targets={[target]} variant="outline" />}
                </>
              ) : (
                <Button
                  size="sm"
                  icon={Pencil}
                  shortcut="e"
                  disabled={editing}
                  onClick={() => setEditing(true)}
                >
                  {t("thing.edit")}
                </Button>
              )}
              <IconButton
                icon={Trash2}
                label={t("thing.remove")}
                onClick={() => setRemoving(true)}
              />
            </>
          }
        />
      }
    >
      {contradictions.length === 0 ? null : (
        <Banner tone="warning" icon={GitCompareArrows}>
          <h2 className="font-medium">
            {t("thing.contradicts", { count: contradictions.length })}
          </h2>
          <ul className="flex min-w-0 flex-col divide-y divide-subtle">
            {contradictions.map(({ id, other, relation }) => (
              <RelationLine
                key={id}
                relation={relation}
                other={other}
                otherId={id}
                ontology={ontology}
              />
            ))}
          </ul>
        </Banner>
      )}
      {thing.issues.length === 0 || editing ? null : (
        <Banner tone="waiting" icon={TriangleAlert}>
          <h2 className="font-medium">{t("thing.misfit")}</h2>
          <ul className="flex flex-col gap-0.5 text-small">
            {thing.issues.map((issue, i) => (
              <li key={i}>
                <TextView text={issueText(issue)} />
              </li>
            ))}
          </ul>
        </Banner>
      )}
      <div className="grid min-w-0 gap-8 @[980px]:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex min-w-0 flex-col gap-8">
          {editing && !isTools ? (
            <ThingForm
              id={thing.id}
              place={place}
              ontology={ontology}
              initial={draftOf(thing)}
              version={thing.proof.batch}
              takesOver={thing.proof.by === "claude"}
              onSaved={() => {
                setEditing(false)
                toast({ tone: "success", icon: CircleCheck, title: t("thing.saved") })
              }}
              onClose={() => setEditing(false)}
            />
          ) : (
            <div className="flex min-w-0 flex-col gap-5">
              {thing.text !== null ? (
                <Markdown source={thing.text} variant="docs" />
              ) : thing.summary !== null ? (
                <p className="text-body text-primary">{thing.summary}</p>
              ) : isTools ? null : (
                <p className="text-body text-tertiary">{t("thing.noText")}</p>
              )}
              <Fields thing={thing} ontology={ontology} />
            </div>
          )}
          <Section title={t("thing.relations")}>
            {groups.length === 0 ? (
              <EmptyState
                icon={Waypoints}
                size="section"
                title={t("thing.alone")}
                description={t("thing.aloneHelp")}
                primary={
                  <Button size="sm" icon={Link2} onClick={() => setLinking(true)}>
                    {t("thing.link")}
                  </Button>
                }
              />
            ) : (
              <Relations groups={groups} ontology={ontology} />
            )}
            {view.around.cut ? <p className="text-small text-tertiary">{t("graph.cut")}</p> : null}
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          <Section title={t("proof.title")}>
            <ProofView proof={thing.proof} />
          </Section>
          <Section title={t("graph.title")}>
            <ThingGraph key={thing.id} id={thing.id} ontology={ontology} />
          </Section>
        </div>
      </div>
      {linking ? (
        <LinkDialog thing={thing} ontology={ontology} onClose={() => setLinking(false)} />
      ) : null}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        tone="danger"
        title={t("thing.removeConfirm", { title: thing.title })}
        body={t(isTools ? "thing.removeTool" : "removeBody")}
        confirmLabel={t("remove")}
        describeError={(cause) => <TextView text={causeTextOf(cause as Cause.Cause<unknown>)} />}
        onConfirm={async () => {
          const exit = await remove({ payload: { id: thing.id } })
          if (Exit.isFailure(exit)) throw exit.cause
          toast({ tone: "success", icon: Trash2, title: t("thing.removed") })
          navigate(HOME_ROUTE)
        }}
      />
    </Page>
  )
}

/** A thing, once the base says what it is: being read, gone, or why it cannot be read. */
const ThingContent = ({
  id,
  ontology,
}: {
  readonly id: string
  readonly ontology: Ontology
}): ReactNode => {
  const t = useT(KnowledgeMessages)
  const result = useAtomValue(thingAtom(id))
  const breadcrumb = [
    { label: t("title"), href: hrefOf(HOME_ROUTE) },
    { label: t("list.title"), href: hrefOf(THINGS_ROUTE) },
  ]
  if (AsyncResult.isSuccess(result)) {
    return result.value === null ? (
      <PageNotFound
        icon={SearchX}
        title={t("thing.goneTitle")}
        description={t("thing.goneHelp")}
        breadcrumb={breadcrumb}
        back={{ label: t("list.see"), href: hrefOf(THINGS_ROUTE) }}
      />
    ) : (
      <ThingBody view={result.value} ontology={ontology} />
    )
  }
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={t("thing.reading")}
          documentTitle={t("thing.reading")}
          breadcrumb={breadcrumb}
        />
      }
    >
      {AsyncResult.isFailure(result) ? (
        <ErrorState
          title={t("error.thing")}
          message={<TextView text={causeTextOf(result.cause)} />}
        />
      ) : (
        <SkeletonText lines={6} />
      )}
    </Page>
  )
}

/** `/t/:id`: a thing, its text, its fields, where it comes from and what it is related to. */
export const ThingPage = ({ params }: PageProps) => {
  const t = useT(KnowledgeMessages)
  const id = params.id ?? ""
  return (
    <BasePage title={t("thing.reading")}>
      {(_, ontology) => <ThingContent key={id} id={id} ontology={ontology} />}
    </BasePage>
  )
}
