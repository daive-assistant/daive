import {
  type ChannelStatus,
  type DataSourceStatus,
  pageField,
  type StoreInfo,
  StoreMessages,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useHasText, useT, useText } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  ConfirmDialog,
  EmptyState,
  GroupLabel,
  IconButton,
  InlineNotice,
  ListSkeleton,
  PreferenceCard,
  StatusDot,
  useNow,
} from "@daive/sdk/ui"
import { channelsAtom, hrefOf, loadableOf, pluginsAtom, usePageContext } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Database, Puzzle, RefreshCw, RotateCcw } from "lucide-react"
import { useId, useState } from "react"
import { SettingsFrame } from "../../settings/index.ts"
import { ConnectionRow } from "../components/ConnectionRow.tsx"
import { rebuildStoreAtom, refreshSourceAtom, sourcesAtom, storeInfoAtom } from "../data/sources.ts"
import { SyncWebMessages } from "../messages.ts"
import { readStateOf, showsKey, sourceGroups, storeRows } from "../model/dataSources.ts"

/** Its state as a dot; the words beside it say it too. */
const TONES = {
  idle: "neutral",
  ok: "success",
  reading: "working",
  limited: "waiting",
  failing: "danger",
} as const satisfies Record<DataSourceStatus["state"], string>

/**
 * One instance: its source's label (and its key, beside a source that has several), its state in
 * words, why it fails, its last and next reads, how many rows it holds, "Read now".
 */
const SourceRow = ({
  source,
  withKey,
  now,
  onRefresh,
}: {
  readonly source: DataSourceStatus
  readonly withKey: boolean
  readonly now: number
  readonly onRefresh: () => void
}) => {
  const t = useT(SyncWebMessages)
  const text = useText()
  const f = useFormatters()
  const read = readStateOf(source, now)
  // Limited: the service goes well and gave the hour; a calm sentence, never the danger tone.
  const state =
    read._tag === "Failing"
      ? t("failingSince", { time: f.time(read.since) })
      : read._tag === "Limited"
        ? text(StoreMessages.text("source.limited"))
        : read._tag === "Reading"
          ? t("reading")
          : read._tag === "Never"
            ? t("never")
            : t("read", { time: f.relativeTime(read.at, now) })
  const label = withKey ? `${text(source.label)} · ${source.key}` : text(source.label)
  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-2 px-4 py-4">
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <p className="text-body font-medium text-primary">
          <TextView text={source.label} />
          {withKey ? (
            <span className="ml-2 font-mono text-small font-normal text-tertiary">
              {source.key}
            </span>
          ) : null}
        </p>
        <p className="flex items-center gap-2 text-small text-secondary">
          <StatusDot
            tone={TONES[source.state]}
            pulse={source.state === "reading"}
            label={state}
            size={6}
          />
          <span aria-hidden>{state}</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{t("rows", { count: source.rows })}</span>
        </p>
        {source.state === "failing" && source.message !== null ? (
          <p className="text-body text-danger">
            <TextView text={source.message} />
          </p>
        ) : null}
      </div>
      <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-small">
        {/* Failing or limited: when it last worked, by the clock, which is how old what it shows may be. */}
        <dt className="text-tertiary">
          {source.state === "failing" ? t("lastSuccess") : t("lastRead")}
        </dt>
        <dd className="text-secondary tabular-nums">
          {source.readAt === null
            ? t("none")
            : source.state === "failing" || source.state === "limited"
              ? f.time(source.readAt)
              : f.relativeTime(source.readAt, now)}
        </dd>
        <dt className="text-tertiary">{t("next")}</dt>
        <dd className="text-secondary tabular-nums">
          {source.nextAt === null
            ? "–"
            : source.live
              ? t("nextAtLatest", { time: f.time(source.nextAt) })
              : f.time(source.nextAt)}
        </dd>
      </dl>
      <IconButton
        icon={RefreshCw}
        size="sm"
        label={t("refresh", { source: label })}
        disabled={source.state === "reading"}
        onClick={onRefresh}
      />
    </li>
  )
}

/**
 * The instances of the plugins' sources, by plugin, each with "Read now", under the connections
 * that speak for them; "Read all now" above.
 */
const Sources = ({
  sources,
  channels,
  names,
  onRead,
}: {
  readonly sources: ReadonlyArray<DataSourceStatus>
  readonly channels: ReadonlyArray<ChannelStatus>
  readonly names: ReadonlyMap<string, string>
  readonly onRead: (id?: string) => void
}) => {
  const t = useT(SyncWebMessages)
  const now = useNow()
  return (
    <div className="flex flex-col gap-6">
      {sourceGroups(sources, names, channels).map((group) => (
        <section key={group.owner} className="flex flex-col gap-2">
          <GroupLabel as="h2">{group.name}</GroupLabel>
          <PreferenceCard>
            <ul
              aria-label={t("sourcesList", { plugin: group.name })}
              className="divide-y divide-subtle"
            >
              {group.channels.map((channel) => (
                <ConnectionRow
                  key={channel.id}
                  channel={channel}
                  service={group.name}
                  sources={group.sources}
                />
              ))}
              {group.sources.map((source) => (
                <SourceRow
                  key={source.id}
                  source={source}
                  withKey={showsKey(source, sources)}
                  now={now}
                  onRefresh={() => onRead(source.id)}
                />
              ))}
            </ul>
          </PreferenceCard>
        </section>
      ))}
    </div>
  )
}

/** One store: its plugin, its size, its kinds with their rows, "Rebuild" asked first. */
const StoreCard = ({
  store,
  onRebuilt,
}: {
  readonly store: StoreInfo & { readonly name: string }
  readonly onRebuilt: () => void
}) => {
  const t = useT(SyncWebMessages)
  const f = useFormatters()
  const id = useId()
  const rebuild = useAtomSet(rebuildStoreAtom, { mode: "promiseExit" })
  const [asking, setAsking] = useState(false)
  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-2 px-4 py-4">
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <p id={id} className="text-body font-medium text-primary">
          {store.name}
          <span className="ml-2 text-small font-normal text-tertiary tabular-nums">
            {t("storeSize", { size: f.bytes(store.bytes) })}
          </span>
        </p>
        <dl
          aria-label={t("storeKinds", { plugin: store.name })}
          className="grid grid-cols-[auto_auto] justify-start gap-x-3 gap-y-0.5 text-small"
        >
          {store.kinds.map((kind) => (
            <div key={kind.kind} className="contents">
              <dt className="font-mono text-secondary">{kind.kind}</dt>
              <dd className="text-tertiary tabular-nums">{t("rows", { count: kind.rows })}</dd>
            </div>
          ))}
        </dl>
      </div>
      <Button
        size="sm"
        variant="secondary"
        icon={RotateCcw}
        aria-label={t("rebuildLabel", { plugin: store.name })}
        onClick={() => setAsking(true)}
      >
        {t("rebuild")}
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        tone="danger"
        title={t("rebuildTitle", { plugin: store.name })}
        body={t("rebuildBody")}
        confirmLabel={t("rebuild")}
        describeError={() => t("rebuildFailed")}
        onConfirm={async () => {
          const exit = await rebuild({ payload: { owner: store.owner } })
          onRebuilt()
          if (Exit.isFailure(exit)) throw exit.cause
        }}
      />
    </li>
  )
}

/** What each plugin's store holds, read as the tab opens and again after a read or a rebuild. */
const Stores = ({ names }: { readonly names: ReadonlyMap<string, string> }) => {
  const t = useT(SyncWebMessages)
  const id = useId()
  const stores = useAtomValue(storeInfoAtom)
  const refresh = useAtomRefresh(storeInfoAtom)
  return (
    <section className="flex flex-col gap-2">
      <GroupLabel as="h2" id={id}>
        {t("storesGroup")}
      </GroupLabel>
      <AsyncContent
        state={loadableOf(stores)}
        skeleton={<ListSkeleton rows={1} />}
        errorTitle={t("storesReadFailed")}
        onRetry={refresh}
        isEmpty={(all) => all.length === 0}
        empty={<EmptyState icon={Database} size="inline" title={t("storesEmpty")} />}
      >
        {(all) => (
          <PreferenceCard aria-labelledby={id}>
            <ul className="divide-y divide-subtle">
              {storeRows(all, names).map((store) => (
                <StoreCard key={store.owner} store={store} onRebuilt={refresh} />
              ))}
            </ul>
          </PreferenceCard>
        )}
      </AsyncContent>
    </section>
  )
}

/**
 * `#/settings/data-sources`: the services the plugins read, how each read went, when the next one
 * comes, a way to read one or all of them now; then what each plugin's store keeps, and a way to
 * rebuild it.
 */
const DataSourcesTab = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("settings.dataSources") },
  })
  const t = useT(SyncWebMessages)
  const hasText = useHasText()
  const sources = useAtomValue(sourcesAtom)
  const followed = useAtomValue(channelsAtom)
  const plugins = useAtomValue(pluginsAtom)
  const refreshStores = useAtomRefresh(storeInfoAtom)
  const refresh = useAtomSet(refreshSourceAtom, { mode: "promiseExit" })
  const [failed, setFailed] = useState(false)
  const names = new Map(
    AsyncResult.isSuccess(plugins)
      ? plugins.value.map(({ manifest }) => [manifest.id, manifest.name] as const)
      : [],
  )
  const read = async (id?: string) => {
    setFailed(false)
    const exit = await refresh({ payload: id === undefined ? {} : { id } })
    setFailed(Exit.isFailure(exit))
    refreshStores()
  }
  // A plugin's words come a moment after the page: its sources wait for them.
  const worded = (all: ReadonlyArray<DataSourceStatus>) =>
    all.filter((source) => hasText(source.label))
  const channels = AsyncResult.isSuccess(followed)
    ? followed.value.filter((channel) => hasText(channel.label))
    : []
  const any = AsyncResult.isSuccess(sources) && worded(sources.value).length > 0
  return (
    <SettingsFrame
      title={t("title")}
      description={t("intro")}
      actions={
        any ? (
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void read()}>
            {t("readAll")}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6">
        {failed ? <InlineNotice tone="danger">{t("refreshFailed")}</InlineNotice> : null}
        <AsyncContent
          state={loadableOf(sources)}
          skeleton={<ListSkeleton rows={2} />}
          errorTitle={t("readFailed")}
          isEmpty={(all) => worded(all).length === 0 && channels.length === 0}
          empty={
            <EmptyState
              icon={Puzzle}
              size="section"
              title={t("empty")}
              description={t("emptyHelp")}
              primary={
                <Button variant="secondary" href={hrefOf("/plugins")}>
                  {t("seePlugins")}
                </Button>
              }
            />
          }
        >
          {(all) => (
            <Sources
              sources={worded(all)}
              channels={channels}
              names={names}
              onRead={(id) => void read(id)}
            />
          )}
        </AsyncContent>
        <Stores names={names} />
      </div>
    </SettingsFrame>
  )
}

export default DataSourcesTab
