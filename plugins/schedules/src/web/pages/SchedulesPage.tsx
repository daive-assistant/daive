import { aloneHeldUntil, pageField } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  ErrorState,
  KindIcon,
  ListSkeleton,
  Page,
  PageHeader,
  SearchField,
  SegmentedControl,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  DraftsSection,
  hrefOf,
  navigate,
  type QueryCodec,
  useHost,
  usePageContext,
  useQuery,
  useRouteQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CalendarClock, CalendarRange, CirclePause, ListIcon, Plus, Sparkles } from "lucide-react"
import { useEffect, useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import { draftRoute, movedRoute, newRoute } from "../../shared/routes.ts"
import { Agenda } from "../components/Agenda.tsx"
import { useDraftsBeingWritten } from "../components/AuthorDock.tsx"
import { ScheduleList } from "../components/ScheduleList.tsx"
import { SentenceField } from "../components/Sentence.tsx"
import { type ScheduleWorld, useSchedules, useScheduleWorld } from "../components/world.ts"
import {
  agendaRunsAtom,
  discardScheduleDraftAtom,
  PLUGIN_ID,
  preferencesAtom,
  scheduleDraftsAtom,
  schedulesAtom,
} from "../data/atoms.ts"
import { lastRunsOf } from "../model/lastRun.ts"

/** From how many schedules a search helps. */
const SEARCH_FROM = 6

/** What the page shows, in its address: my schedules as a list, or their next days. */
interface View {
  readonly view: "list" | "week"
}

const QUERY: QueryCodec<View> = {
  decode: (params) => ({ view: params.get("view") === "week" ? "week" : "list" }),
  encode: ({ view }) => (view === "week" ? "?view=week" : ""),
}

/**
 * Nothing scheduled: what a schedule is, the sentence to write one, and a few to start from. Each
 * opens the form filled with it: nothing is created from here.
 */
const Nothing = ({ world }: { readonly world: ScheduleWorld }) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const [sentence, setSentence] = useState("")
  const workspace = world.workspaces?.[0]?.name
  const action = world.launchables?.find(
    (one) => one.issues.length === 0 && one.subject.kind !== "session",
  )
  const examples =
    workspace === undefined
      ? []
      : [
          ...(action === undefined
            ? []
            : [t("example.weekday", { action: text(action.label), workspace })]),
          t("example.friday", { workspace }),
          t("example.monday", { workspace }),
        ]
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-6 rounded-2xl border border-default bg-raised p-8">
      <div className="flex items-center gap-4">
        <KindIcon icon={CalendarClock} tint="violet" size={36} label="" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-heading font-semibold text-primary">{t("list.empty")}</h2>
          <p className="text-body text-secondary">{t("list.emptyHelp")}</p>
        </div>
      </div>
      <SentenceField
        world={world}
        text={sentence}
        onText={setSentence}
        submitLabel={t("sentence.start")}
        onRead={(_, said) => navigate(newRoute({ say: said }))}
      />
      {examples.length === 0 ? null : (
        <ul className="flex flex-col divide-y divide-subtle overflow-hidden rounded-xl border border-subtle">
          {examples.map((example) => (
            <li key={example}>
              <a
                href={hrefOf(newRoute({ say: example }))}
                className="flex items-center gap-3 px-4 py-2.5 text-body text-secondary transition-colors hover:bg-hover hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
              >
                <CalendarClock aria-hidden className="size-4 shrink-0 text-tertiary" />
                {example}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * `/p/schedules`: my schedules, those not on here apart, and the drafts of new ones; or, as « Next
 * 7 days », what ran today and what comes. An address of the page as it was (`?name=`, `?write=1`)
 * goes to the page it names now. `n` starts a new one, `/` searches.
 */
export const SchedulesPage = () => {
  const t = useT(ScheduleMessages)
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("schedules") },
  })
  const moved = movedRoute(useQuery())
  useEffect(() => {
    if (moved !== null) navigate(moved, { replace: true })
  }, [moved])
  const host = useHost()
  const world = useScheduleWorld()
  const { result, all } = useSchedules()
  const refresh = useAtomRefresh(schedulesAtom)
  const drafts = useAtomValue(scheduleDraftsAtom)
  const discardDraft = useAtomSet(discardScheduleDraftAtom, { mode: "promiseExit" })
  const writing = useDraftsBeingWritten()
  const runs = useAtomValue(agendaRunsAtom)
  const preferences = useAtomValue(preferencesAtom)
  const [{ view }, update] = useRouteQuery(QUERY)
  const [search, setSearch] = useState("")
  useShortcut(
    {
      id: "schedules.new",
      keys: ["n"],
      scope: "list",
      group: ScheduleMessages.text("shortcut.group"),
      label: ScheduleMessages.text("shortcut.new"),
      run: () => navigate(newRoute()),
    },
    [],
  )

  const held = AsyncResult.isSuccess(preferences)
    ? aloneHeldUntil(preferences.value.automations, world.now)
    : null
  const draftList = Option.getOrElse(AsyncResult.value(drafts), () => [])
  const some = all !== null && all.length > 0
  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <>
              <Button variant="secondary" icon={Sparkles} href={hrefOf(newRoute({ claude: true }))}>
                {t("page.newWithClaude")}
              </Button>
              <Button variant="primary" icon={Plus} shortcut="n" href={hrefOf(newRoute())}>
                {t("page.new")}
              </Button>
            </>
          }
          toolbar={
            some ? (
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                <SegmentedControl<View["view"]>
                  aria-label={t("view.label")}
                  value={view}
                  options={[
                    { value: "list", label: t("view.list"), icon: ListIcon },
                    { value: "week", label: t("view.week"), icon: CalendarRange },
                  ]}
                  onChange={(next) => update(() => ({ view: next }))}
                />
                {view === "list" && all.length >= SEARCH_FROM ? (
                  <div className="ml-auto w-72 max-w-full">
                    <SearchField
                      value={search}
                      onChange={setSearch}
                      placeholder={t("list.filter")}
                      aria-label={t("list.filterLabel")}
                      pageSearch
                    />
                  </div>
                ) : null}
              </div>
            ) : undefined
          }
        />
      }
    >
      {held === null ? null : (
        <Banner
          tone="warning"
          icon={CirclePause}
          actions={
            <Button size="sm" variant="secondary" href={hrefOf("/settings/automations")}>
              {t("page.automationsSettings")}
            </Button>
          }
        >
          {t("page.automationsPaused")}
        </Banner>
      )}
      {view === "week" && some ? null : (
        <DraftsSection
          drafts={draftList}
          failure={
            AsyncResult.isFailure(drafts) && draftList.length === 0 ? (
              <TextView text={causeTextOf(drafts.cause)} />
            ) : null
          }
          routeOf={draftRoute}
          icon={CalendarClock}
          testId="schedule-drafts"
          originOf={(origin) =>
            origin.startsWith("copy:")
              ? t("draft.copyOf", { name: origin.slice("copy:".length) })
              : null
          }
          writing={(id) => writing.has(id)}
          onDiscard={async (id) => {
            const exit = await discardDraft({ payload: { id } })
            if (Exit.isFailure(exit)) {
              host.toast({
                tone: "danger",
                title: ScheduleMessages.text("draft.discardFailed"),
                body: causeTextOf(exit.cause),
              })
            }
          }}
        />
      )}
      {all === null ? (
        AsyncResult.isFailure(result) ? (
          <ErrorState
            title={t("list.errorTitle")}
            message={<TextView text={causeTextOf(result.cause)} />}
            onRetry={refresh}
          />
        ) : (
          <ListSkeleton />
        )
      ) : !some ? (
        <Nothing world={world} />
      ) : view === "week" ? (
        <Agenda entries={all} world={world} />
      ) : (
        <ScheduleList
          entries={all}
          world={world}
          query={search}
          lastRuns={lastRunsOf(AsyncResult.isSuccess(runs) ? runs.value : [])}
        />
      )}
    </Page>
  )
}
