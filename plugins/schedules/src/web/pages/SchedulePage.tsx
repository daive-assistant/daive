import { DEFAULT_LATE, pageField, type Value, whenText } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button, DataList, IconButton, Menu, Page, PageHeader, Section } from "@daive/sdk/ui"
import {
  AloneSwitch,
  DryRunsTab,
  hrefOf,
  navigate,
  type PageProps,
  useLateWords,
  usePageContext,
  useQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ExternalLink, MoreHorizontal, Play, SquarePen, Trash2 } from "lucide-react"
import { type ReactNode, useEffect } from "react"
import { ScheduleMessages } from "../../messages.ts"
import { runsAnywhere } from "../../shared/actions.ts"
import type { ScheduleDocument } from "../../shared/document.ts"
import { editRoute, listRoute, scheduleRoute } from "../../shared/routes.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { ActionTile } from "../components/ActionTile.tsx"
import { History } from "../components/History.tsx"
import { LastWeek } from "../components/LastWeek.tsx"
import { NextTimes } from "../components/NextTimes.tsx"
import { Loading, UnknownSchedule, Unreadable } from "../components/PageStates.tsx"
import { StateBadge } from "../components/StateBadge.tsx"
import { StateNotice } from "../components/StateNotice.tsx"
import { useScheduleActions } from "../components/useScheduleActions.tsx"
import { type ScheduleWorld, useSchedules, useScheduleWorld } from "../components/world.ts"
import { PLUGIN_ID, scheduleRunsAtom } from "../data/atoms.ts"
import { labelOf } from "../model/label.ts"
import { nextTimesOf, ringsFrom } from "../model/state.ts"
import { volumeOf } from "../model/volume.ts"

/** How many next times the page says. */
const NEXT_TIMES = 5

/** The box of a section that is not a list. */
const Card = ({ children }: { readonly children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-4 rounded-xl border border-default bg-raised p-5">
    {children}
  </div>
)

const wordsOf = (value: Value): string =>
  typeof value === "string" ? value : JSON.stringify(value)

/** What it runs and what happens around it, a line each. */
const Settings = ({
  entry,
  document,
  world,
  often,
}: {
  readonly entry: ScheduleEntry
  readonly document: ScheduleDocument
  readonly world: ScheduleWorld
  readonly often: string
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const lateWords = useLateWords()
  const { launchable, workspace } = world.contextOf(entry)
  const kind = world.kindOf(document.action)
  return (
    <DataList
      divided
      items={[
        {
          key: t("pane.action"),
          value: (
            <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-medium">
                {launchable == null ? document.action : text(launchable.label)}
              </span>
              {kind === null ? null : <span className="text-secondary">{text(kind.label)}</span>}
              {launchable?.editor === undefined ? null : (
                <a
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                  href={hrefOf(launchable.editor)}
                >
                  <ExternalLink aria-hidden className="size-3.5" />
                  {t("pane.openAction")}
                </a>
              )}
            </span>
          ),
        },
        ...Object.entries(document.inputs).map(([name, value]) => {
          const input = launchable?.inputs.find((one) => one.name === name)
          return {
            id: `input:${name}`,
            key: input === undefined ? name : text(input.label),
            value: (
              <span className="line-clamp-6 min-w-0 whitespace-pre-wrap break-words">
                {wordsOf(value)}
              </span>
            ),
          }
        }),
        {
          key: t("pane.in"),
          value: runsAnywhere(launchable)
            ? t("pane.anywhere")
            : (workspace?.name ?? document.workspace?.name ?? t("pane.noWorkspace")),
        },
        { key: t("pane.volume"), value: often },
        { key: t("pane.ifMissed"), value: lateWords(document.late ?? DEFAULT_LATE) },
        { key: t("pane.meanwhile"), value: t("pane.meanwhileValue") },
        {
          key: t("pane.file"),
          value: (
            <span title={entry.file}>
              <span className="font-mono text-[13px]">{`schedules/${entry.name}.json`}</span>
              {entry.inGit === true ? (
                <span className="text-secondary">{` · ${t("pane.inGit")}`}</span>
              ) : null}
            </span>
          ),
        },
      ]}
    />
  )
}

const ScheduleView = ({
  entry,
  world,
  pauseAtOnce,
}: {
  readonly entry: ScheduleEntry
  readonly world: ScheduleWorld
  /** Open its pause's choices at once (`?pause=1`). */
  readonly pauseAtOnce: boolean
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const f = useFormatters()
  const actions = useScheduleActions(entry, world, () => navigate(listRoute()))
  const runs = useAtomValue(scheduleRunsAtom(entry.name))
  const { document } = entry
  const state = world.stateOf(entry)
  const rule = world.contextOf(entry).rule ?? null
  const label = labelOf(entry)
  const ran = AsyncResult.isSuccess(runs) ? runs.value : []
  const edit = document === null ? null : () => navigate(editRoute(entry.name))
  const { pause, runNow } = actions

  useEffect(() => {
    if (!pauseAtOnce) return
    pause?.()
    navigate(scheduleRoute(entry.name), { replace: true })
  }, [pauseAtOnce])

  const group = ScheduleMessages.text("shortcut.group")
  useShortcut(
    {
      id: "schedules.runNow",
      keys: ["r"],
      scope: "target",
      group,
      label: ScheduleMessages.text("shortcut.runNow"),
      run: () => runNow?.(),
    },
    [entry, runNow === null],
  )
  useShortcut(
    {
      id: "schedules.edit",
      keys: ["e"],
      scope: "target",
      group,
      label: ScheduleMessages.text("shortcut.edit"),
      run: () => edit?.(),
    },
    [entry],
  )
  useShortcut(
    {
      id: "schedules.pause",
      keys: ["p"],
      scope: "target",
      group,
      label: ScheduleMessages.text("shortcut.pause"),
      run: () => pause?.(),
    },
    [pause === null],
  )

  const volume = document === null ? null : volumeOf(ran, document.when, world.zone)
  const late = document?.late ?? DEFAULT_LATE
  return (
    <Page
      header={
        <PageHeader
          title={label}
          documentTitle={label}
          size="detail"
          breadcrumb={[{ label: t("list.back"), href: hrefOf(listRoute()) }]}
          leading={<ActionTile action={document?.action ?? null} world={world} />}
          status={<StateBadge state={state} />}
          description={
            document === null ? (
              <span className="font-mono text-[13px]">{`schedules/${entry.name}.json`}</span>
            ) : (
              <TextView text={whenText(document.when)} />
            )
          }
          actions={
            <>
              <span className="mr-2 flex items-center gap-2 text-body text-secondary">
                <span aria-hidden>{t("pane.onHere")}</span>
                {actions.onHere}
              </span>
              <Menu
                aria-label={t("row.more", { label })}
                align="end"
                items={actions.menu.filter((one) => one.key !== "delete" && one.key !== "end")}
                trigger={<IconButton icon={MoreHorizontal} label={t("row.more", { label })} />}
              />
              <Button variant="ghost" icon={Trash2} onClick={actions.remove}>
                {t(entry.state === "gone" ? "menu.forget" : "pane.delete")}
              </Button>
              {document === null ? null : (
                <Button
                  variant="secondary"
                  icon={SquarePen}
                  shortcut="e"
                  href={hrefOf(editRoute(entry.name))}
                >
                  {t("pane.edit")}
                </Button>
              )}
              <Button
                variant="primary"
                icon={Play}
                shortcut="r"
                disabled={runNow === null}
                onClick={() => runNow?.()}
              >
                {t("pane.runNow")}
              </Button>
            </>
          }
        />
      }
    >
      <StateNotice
        lastFailure={ran.find((run) => run.id === rule?.fellBack?.run)?.error ?? null}
        entry={entry}
        state={state}
        world={world}
        actions={actions}
      />
      {document === null || volume === null ? null : (
        <>
          <div className="grid min-w-0 items-start gap-x-6 gap-y-10 @[960px]:grid-cols-2">
            <Section title={t("pane.when")} description={t("pane.whenHelp")}>
              <Card>
                <p className="text-body font-medium text-primary">
                  <TextView text={whenText(document.when)} />
                </p>
                <NextTimes
                  times={nextTimesOf(entry, state, world.now, world.zone, NEXT_TIMES)}
                  world={world}
                  silent={ringsFrom(entry, state) === null}
                />
              </Card>
            </Section>
            <Section title={t("pane.lastWeek")} description={t("pane.lastWeekHelp")}>
              <Card>
                <LastWeek
                  when={document.when}
                  late={late}
                  now={world.now}
                  zone={world.zone}
                  title={false}
                />
              </Card>
            </Section>
          </div>
          <Section title={t("pane.settings")} description={t("pane.settingsHelp")}>
            <Card>
              <Settings
                entry={entry}
                document={document}
                world={world}
                often={`${text(volume.often)} · ${
                  volume.usualMs === null
                    ? t("volume.unknown")
                    : t("volume.usually", { duration: f.duration(volume.usualMs) })
                }`}
              />
            </Card>
          </Section>
        </>
      )}
      {document === null && rule === null ? null : (
        <Section title={t("pane.howItStarts")} description={t("pane.howItStartsHelp")}>
          {rule === null ? (
            <p className="text-body text-secondary">{t("pane.noRule")}</p>
          ) : rule.standing === "shadow" ? (
            <DryRunsTab owner={PLUGIN_ID} rule={entry.name} />
          ) : (
            <Card>
              <AloneSwitch owner={PLUGIN_ID} rule={entry.name} />
            </Card>
          )}
        </Section>
      )}
      <Section title={t("pane.lastRuns")} description={t("pane.lastRunsHelp")}>
        <History runs={runs} world={world} />
      </Section>
      {actions.dialogs}
    </Page>
  )
}

/**
 * `/p/schedules/s/:name`: one schedule. On here or not, run now, edit, delete; its moment and next
 * times beside its last week, its settings, how it starts (the core's own dry runs and switch), its
 * runs. Its rule's `editor` leads here. `r` `e` `p` run it, edit it, pause it.
 */
export const SchedulePage = ({ params }: PageProps) => {
  const name = params.name ?? ""
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("schedule"), schedule: pageField.reference(name) },
  })
  const pauseAtOnce = useQuery().get("pause") === "1"
  const world = useScheduleWorld()
  const { result, all } = useSchedules()
  if (all === null) {
    return AsyncResult.isFailure(result) ? <Unreadable cause={result.cause} /> : <Loading />
  }
  const entry = all.find((one) => one.name === name)
  if (entry === undefined) return <UnknownSchedule name={name} />
  return <ScheduleView key={entry.name} entry={entry} world={world} pauseAtOnce={pauseAtOnce} />
}
