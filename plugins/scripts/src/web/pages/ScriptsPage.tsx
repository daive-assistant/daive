import { pageField } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  ConfirmDialog,
  EmptyState,
  FilterButton,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  SearchField,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  DraftsSection,
  hrefOf,
  loadableOf,
  navigate,
  RecentRuns,
  useHost,
  usePageContext,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FileTerminal, Plus, ScrollText, Sparkles, TriangleAlert } from "lucide-react"
import { useEffect, useState } from "react"
import { ScriptMessages } from "../../messages.ts"
import { SCRIPT_KIND, type ScriptInfo } from "../../shared/script.ts"
import { SCRIPT_STARTERS } from "../../shared/starters.ts"
import { useDraftsBeingWritten } from "../components/AuthorDock.tsx"
import { useKindIcon, useKindLabel } from "../components/labels.ts"
import { ScriptRow } from "../components/ScriptRow.tsx"
import {
  deleteScriptAtom,
  discardScriptDraftAtom,
  PLUGIN_ID,
  savedScriptAtom,
  scriptDraftsAtom,
  scriptsAtom,
} from "../data/scripts.ts"
import { readOrigin } from "../model/author.ts"
import {
  FLASH_MS,
  filterCounts,
  flashes,
  type ScriptFilter,
  SEARCH_FROM,
  visibleScripts,
} from "../model/list.ts"
import { draftRoute, editorRoute, newRoute } from "../routes.ts"

const ALL: ScriptFilter = { _tag: "All" }

const sameFilter = (a: ScriptFilter, b: ScriptFilter): boolean =>
  a._tag === b._tag && (a._tag !== "Kind" || (b._tag === "Kind" && a.kind === b.kind))

/** The filter buttons: all, one per kind with its icon and count, those with problems. */
const Filters = ({
  scripts,
  filter,
  onChange,
}: {
  readonly scripts: ReadonlyArray<ScriptInfo>
  readonly filter: ScriptFilter
  readonly onChange: (filter: ScriptFilter) => void
}) => {
  const t = useT(ScriptMessages)
  const kindLabel = useKindLabel()
  const iconOf = useKindIcon()
  const counts = filterCounts(scripts)
  return (
    <fieldset className="flex flex-wrap gap-1.5">
      <legend className="sr-only">{t("list.filters")}</legend>
      <FilterButton
        label={t("list.all")}
        count={counts.all}
        active={filter._tag === "All"}
        onClick={() => onChange(ALL)}
      />
      {counts.kinds.map(({ kind, count }) => {
        const of: ScriptFilter = { _tag: "Kind", kind }
        const active = sameFilter(filter, of)
        return (
          <FilterButton
            key={kind}
            label={kindLabel(kind)}
            icon={iconOf(kind)}
            count={count}
            active={active}
            onClick={() => onChange(active ? ALL : of)}
          />
        )
      })}
      {counts.problems === 0 && filter._tag !== "Problems" ? null : (
        <FilterButton
          label={t("list.problems")}
          icon={TriangleAlert}
          count={counts.problems}
          danger
          active={filter._tag === "Problems"}
          onClick={() => onChange(filter._tag === "Problems" ? ALL : { _tag: "Problems" })}
        />
      )}
    </fieldset>
  )
}

/** The starters beside "New script" when there is no script yet, the blank one left out. */
const Starters = () => {
  const text = useText()
  return (
    <span className="flex flex-wrap justify-center gap-2">
      {SCRIPT_STARTERS.filter((starter) => starter.id !== "blank").map((starter) => (
        <Button
          key={starter.id}
          variant="secondary"
          href={hrefOf(newRoute({ starter: starter.id }))}
          title={text(starter.description)}
        >
          {text(starter.title)}
        </Button>
      ))}
    </span>
  )
}

/** What a draft was made from, in the list's words; nothing for a blank one. */
const useOriginWords = () => {
  const t = useT(ScriptMessages)
  const text = useText()
  return (origin: string): string | null => {
    const read = readOrigin(origin)
    if (read === null) return null
    switch (read._tag) {
      case "Claude":
        return t("draft.withClaude")
      case "Copy":
        return t("draft.copyOf", { name: read.name })
      case "Starter": {
        const starter = SCRIPT_STARTERS.find((one) => one.id === read.starter)
        return starter === undefined ? null : t("draft.fromStarter", { title: text(starter.title) })
      }
    }
  }
}

/**
 * My drafts of new scripts, above the list: to resume, or discard after a confirmation; each says
 * when it last changed, and whether Claude is writing in it.
 */
const Drafts = () => {
  const host = useHost()
  const drafts = useAtomValue(scriptDraftsAtom)
  const discard = useAtomSet(discardScriptDraftAtom, { mode: "promiseExit" })
  const writing = useDraftsBeingWritten()
  const originWords = useOriginWords()
  // As last read, kept through a failure; a failure with none read is told, not "no drafts".
  const list = AsyncResult.isSuccess(drafts)
    ? drafts.value
    : AsyncResult.isFailure(drafts)
      ? Option.match(drafts.previousSuccess, { onNone: () => [], onSome: (one) => one.value })
      : []
  const failure =
    AsyncResult.isFailure(drafts) && Option.isNone(drafts.previousSuccess) ? (
      <TextView text={causeTextOf(drafts.cause)} />
    ) : undefined
  return (
    <DraftsSection
      drafts={list}
      loading={AsyncResult.isInitial(drafts)}
      failure={failure}
      routeOf={(id) => draftRoute(id)}
      icon={FileTerminal}
      originOf={originWords}
      writing={(id) => writing.has(id)}
      onDiscard={async (id) => {
        const exit = await discard({ payload: { id } })
        if (Exit.isFailure(exit))
          host.toast({
            tone: "danger",
            title: ScriptMessages.text("draft.discardFailed"),
            body: causeTextOf(exit.cause),
          })
      }}
      testId="script-drafts"
    />
  )
}

/**
 * `/p/scripts`: my scripts, searched and filtered, each launched, changed, duplicated or deleted
 * from here, and the drafts I left; the last runs of every script under them.
 */
export const ScriptsPage = () => {
  usePageContext({ owner: PLUGIN_ID, kind: "page", fields: { page: pageField.technical("list") } })
  const t = useT(ScriptMessages)
  const host = useHost()
  const scripts = useAtomValue(scriptsAtom)
  const remove = useAtomSet(deleteScriptAtom, { mode: "promiseExit" })
  const saved = useAtomValue(savedScriptAtom)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<ScriptFilter>(ALL)
  const [deleting, setDeleting] = useState<ScriptInfo | null>(null)
  const [now, setNow] = useState(() => Date.now())

  // The row just saved scrolls into view and glows for a moment, then fades.
  useEffect(() => {
    if (saved === null || Date.now() - saved.at >= FLASH_MS) return
    setNow(Date.now())
    const frame = requestAnimationFrame(() =>
      document
        .querySelector(`[data-script="${CSS.escape(saved.name)}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
    )
    const timer = setTimeout(() => setNow(Date.now()), FLASH_MS - (Date.now() - saved.at))
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [saved])

  const newButton = (
    <Button variant="primary" icon={Plus} href={hrefOf(newRoute())}>
      {t("page.new")}
    </Button>
  )
  const withClaude = (
    <Button variant="secondary" icon={Sparkles} href={hrefOf(newRoute({ claude: true }))}>
      {t("author.create")}
    </Button>
  )

  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <>
              {withClaude}
              {newButton}
            </>
          }
        />
      }
    >
      <div className="flex flex-col gap-8">
        <Drafts />
        <AsyncContent
          state={loadableOf(scripts)}
          skeleton={<ListSkeleton rows={4} />}
          errorTitle={t("list.errorTitle")}
          isEmpty={(all) => all.length === 0}
          empty={
            <EmptyState
              icon={ScrollText}
              size="hero"
              title={t("empty.title")}
              description={t("empty.description")}
              primary={newButton}
              secondary={
                <span className="flex flex-wrap justify-center gap-2">
                  {withClaude}
                  <Starters />
                </span>
              }
            />
          }
        >
          {(all) => {
            const shown = visibleScripts(all, query, filter)
            const needle = query.trim()
            return (
              <div className="flex flex-col gap-10">
                <div className="flex flex-col gap-3">
                  {all.length >= SEARCH_FROM ? (
                    <div className="flex w-full flex-wrap items-center gap-2">
                      <div className="w-full sm:w-72">
                        <SearchField
                          value={query}
                          onChange={setQuery}
                          placeholder={t("list.search")}
                          aria-label={t("list.searchLabel")}
                          pageSearch
                        />
                      </div>
                      <Filters scripts={all} filter={filter} onChange={setFilter} />
                      <p className="ml-auto text-small text-secondary tabular-nums">
                        {shown.length === all.length
                          ? t("list.count", { count: all.length })
                          : t("list.countOf", { shown: shown.length, total: all.length })}
                      </p>
                    </div>
                  ) : null}
                  {shown.length === 0 ? (
                    <EmptyState
                      size="section"
                      framed
                      icon={ScrollText}
                      title={t("list.noMatch")}
                      description={t("list.noMatchDescription")}
                      primary={
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setQuery("")
                            setFilter(ALL)
                          }}
                        >
                          {t("list.showAll")}
                        </Button>
                      }
                    />
                  ) : (
                    <List
                      aria-label={t("list.label")}
                      variant="card"
                      items={shown}
                      getKey={(script) => script.name}
                      onOpen={(script) => navigate(editorRoute(script.name))}
                      renderRow={(script) => (
                        <ScriptRow
                          script={script}
                          query={needle}
                          glowing={flashes(saved, script.name, now)}
                          onDelete={setDeleting}
                        />
                      )}
                    />
                  )}
                </div>
                <RecentRuns kind={SCRIPT_KIND} />
              </div>
            )
          }}
        </AsyncContent>
      </div>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        tone="danger"
        title={deleting === null ? "" : t("delete.title", { name: deleting.name })}
        body={
          deleting === null ? null : (
            <span className="flex flex-col gap-1">
              <span>{t("delete.description")}</span>
              <code className="font-mono text-mono-sm text-secondary">{`scripts/${deleting.name}/`}</code>
            </span>
          )
        }
        confirmLabel={t("delete.confirm")}
        onConfirm={async () => {
          if (deleting === null) return
          const name = deleting.name
          const exit = await remove({ payload: { name } })
          if (Exit.isFailure(exit)) throw exit.cause
          host.toast({ tone: "success", title: ScriptMessages.text("delete.done", { name }) })
        }}
        describeError={(cause) =>
          Cause.isCause(cause) ? <TextView text={causeTextOf(cause)} /> : null
        }
      />
    </Page>
  )
}
