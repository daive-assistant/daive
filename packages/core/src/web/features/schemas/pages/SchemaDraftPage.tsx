import { pageField, Refused, type SchemaDraftState, type SchemaEntry } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, PageHeader } from "@daive/sdk/ui"
import {
  catalogAtom,
  causeTextOf,
  DockedPage,
  namedSchemasAtom,
  navigate,
  type PageProps,
  useDraftPage,
  usePageContext,
  useQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { Trash2 } from "lucide-react"
import { type ReactNode, useEffect, useMemo, useState } from "react"
import { SchemaForm } from "../components/SchemaForm.tsx"
import {
  BrokenSchema,
  SchemaLoading,
  SchemaNotFound,
  SchemasFailed,
  useSchemaBreadcrumb,
} from "../components/SchemaStates.tsx"
import { useSchemaDock } from "../components/useSchemaDock.ts"
import { discardSchemaDraftAtom, mySchemasAtom, schemaDraftFileAtom } from "../data/schemas.ts"
import { SchemasWebMessages } from "../messages.ts"
import { draftRoute, LIST, mineRoute } from "../model/addresses.ts"
import { draftOfFile, draftOfNew, duplicateOf } from "../model/draft.ts"

/** Nothing is followed while the draft is not on disk yet. */
const notMade: Atom.Atom<AsyncResult.AsyncResult<SchemaDraftState, unknown>> = Atom.make(
  AsyncResult.initial<SchemaDraftState, unknown>(),
)

/** A draft whose file does not read (Claude is half way, or it is broken): why, Claude beside it. */
const BrokenDraft = ({ id, entry }: { readonly id: string; readonly entry: SchemaEntry }) => {
  const t = useT(SchemasWebMessages)
  const breadcrumb = useSchemaBreadcrumb()
  const dock = useSchemaDock({ _tag: "Draft", id }, true)
  const discard = useAtomSet(discardSchemaDraftAtom, { mode: "promiseExit" })
  const [failure, setFailure] = useState<ReactNode>(null)
  return (
    <DockedPage
      dock={dock}
      header={
        <PageHeader
          title={t("editor.newTitle")}
          documentTitle={t("editor.newTitle")}
          size="detail"
          sticky={false}
          breadcrumb={breadcrumb}
          description={t("editor.brokenDraft")}
        />
      }
    >
      <BrokenSchema
        issues={entry.issues}
        file={entry.file}
        failure={failure}
        action={
          <Button
            variant="danger"
            size="sm"
            icon={Trash2}
            onClick={async () => {
              const exit = await discard({ payload: { id } })
              if (Exit.isSuccess(exit)) navigate(LIST)
              else setFailure(<TextView text={causeTextOf(exit.cause)} />)
            }}
          >
            {t("editor.discardDraft")}
          </Button>
        }
      />
    </DockedPage>
  )
}

/**
 * `/settings/schemas/new` (`?from=<whole name>`, `?claude=1`) and `/settings/schemas/drafts/:id`:
 * the editor of a new schema. Opening it writes nothing: my first change, or my first message to
 * Claude, makes the draft, which then has its own address.
 */
const SchemaDraftPage = ({ params }: PageProps) => {
  const claude = useQuery().get("claude") === "1"
  const { id, start, onMade } = useDraftPage(params.id ?? null, (one) => draftRoute(one, claude))
  usePageContext({
    owner: "core",
    kind: "page",
    fields:
      start === null
        ? {
            page: pageField.technical("settings.schemas.draft"),
            draft: pageField.technical(id),
          }
        : { page: pageField.technical("settings.schemas.new") },
  })
  const t = useT(SchemasWebMessages)
  const text = useText()
  const result = useAtomValue(start === null ? schemaDraftFileAtom(id) : notMade)
  const mine = useAtomValue(mySchemasAtom)
  const catalog = useAtomValue(catalogAtom)
  const schemas = useAtomValue(namedSchemasAtom)
  const from = start?.get("from") ?? null
  const taken = useMemo(
    () =>
      new Set(
        Option.getOrElse(AsyncResult.value(mine), () => []).map((one: SchemaEntry) => one.name),
      ),
    [mine],
  )
  const source = schemas.find((one) => one.name === from)
  const given = source === undefined ? "" : text(source.label)
  // Two of mine under one label could not be told apart where a type is picked.
  const label = schemas.some((one) => one.mine && text(one.label) === given)
    ? t("editor.copyLabel", { label: given })
    : given
  const fresh = useMemo(
    () => draftOfNew(source === undefined ? undefined : duplicateOf(source, label, taken)),
    [source, taken, label],
  )
  // What my last write left, until the file says it, or says something newer.
  const [written, setWritten] = useState<{
    readonly id: string
    readonly entry: SchemaEntry
    readonly before: string | null
  } | null>(null)
  const last = written !== null && written.id === id ? written : null
  const watched: SchemaDraftState | null = AsyncResult.isSuccess(result)
    ? result.value
    : AsyncResult.isInitial(result) && last !== null
      ? { _tag: "Draft", id, entry: last.entry }
      : null
  const savedAs = watched?._tag === "Gone" ? watched.savedAs : null
  useEffect(() => {
    if (savedAs !== null) navigate(mineRoute(savedAs), { replace: true })
  }, [savedAs])
  if (watched?._tag === "Gone") {
    return savedAs === null ? <SchemaNotFound why="editor.goneTitle" /> : <SchemaLoading />
  }
  if (watched === null && start === null) {
    if (!AsyncResult.isFailure(result)) return <SchemaLoading />
    // A draft that does not exist is refused; any other failure says why.
    return Option.getOrUndefined(Cause.findErrorOption(result.cause)) instanceof Refused ? (
      <SchemaNotFound why="editor.goneTitle" />
    ) : (
      <SchemasFailed cause={result.cause} />
    )
  }
  if (watched === null && from !== null) {
    // The copy waits for what it copies, and for my schemas' names: it takes a free one.
    if (AsyncResult.isInitial(catalog) || AsyncResult.isInitial(mine)) return <SchemaLoading />
    if (AsyncResult.isFailure(catalog)) return <SchemasFailed cause={catalog.cause} />
    if (source === undefined) return <SchemaNotFound why="given.missing" />
  }
  const followed = watched?.entry ?? null
  const entry =
    followed !== null && last !== null && followed.digest === last.before ? last.entry : followed
  if (entry !== null && entry.document === null) return <BrokenDraft id={id} entry={entry} />
  return (
    <SchemaForm
      key={id}
      initial={
        entry !== null && entry.document !== null
          ? draftOfFile(entry.document, entry.digest)
          : fresh
      }
      entry={entry}
      taken={taken}
      claude={claude}
      file={{
        id,
        made: entry !== null,
        origin: from === null ? null : `copy:${from}`,
        onWritten: (next) =>
          setWritten({ id, entry: next, before: followed === null ? null : followed.digest }),
        onMade,
      }}
    />
  )
}

export default SchemaDraftPage
