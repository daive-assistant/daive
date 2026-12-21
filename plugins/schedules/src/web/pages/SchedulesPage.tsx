import { aloneHeldUntil } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  EmptyState,
  ErrorState,
  ListSkeleton,
  Page,
  PageHeader,
} from "@daive/sdk/ui"
import {
  hrefOf,
  loadableOf,
  navigate,
  type QueryCodec,
  useLaunch,
  useRouteQuery,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowLeft, CalendarClock, CirclePause, Plus } from "lucide-react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { ScheduleMessages } from "../../messages.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { Agenda, agendaRowsOf } from "../components/Agenda.tsx"
import { rowKeyOf } from "../components/AgendaRow.tsx"
import { ScheduleForm } from "../components/ScheduleForm.tsx"
import {
  labelOf,
  listOrderOf,
  matchesQuery,
  ScheduleList,
  useScheduleWords,
} from "../components/ScheduleList.tsx"
import { SchedulePane } from "../components/SchedulePane.tsx"
import { SentenceLine } from "../components/SentenceLine.tsx"
import { TurnOnDialog } from "../components/TurnOnDialog.tsx"
import { type ScheduleWorld, useScheduleWorld } from "../components/world.ts"
import {
  agendaRunsAtom,
  firingsAtom,
  preferencesAtom,
  presenceAtom,
  schedulesAtom,
} from "../data/atoms.ts"
import {
  AGENDA_DAYS,
  type AgendaRow,
  type AgendaSchedule,
  agendaOf,
  midnightOf,
} from "../model/agenda.ts"
import type { ScheduleState } from "../model/state.ts"

/**
 * The page's query: the schedule open (`name`), its form (`edit`), its pause's choices (`pause`),
 * the line to write a new one focused (`write`). `edit` alone: a new schedule's form.
 */
interface ScheduleQuery {
  readonly name: string | null
  readonly edit: boolean
  readonly pause: boolean
  readonly write: boolean
  /** A sentence to fill the line with, from a proposal of Claude's. */
  readonly say: string | null
}

const QUERY: QueryCodec<ScheduleQuery> = {
  decode: (params) => ({
    name: params.get("name"),
    edit: params.get("edit") === "1",
    pause: params.get("pause") === "1",
    write: params.get("write") === "1",
    say: params.get("say"),
  }),
  encode: (query) => {
    const params = new URLSearchParams()
    if (query.name !== null) params.set("name", query.name)
    if (query.edit) params.set("edit", "1")
    if (query.pause) params.set("pause", "1")
    if (query.write) params.set("write", "1")
    if (query.say !== null) params.set("say", query.say)
    const text = params.toString()
    return text === "" ? "" : `?${text}`
  },
}

/** The states in which a schedule's rule rings nothing here, whatever its `from`. */
const SILENT: ReadonlySet<ScheduleState> = new Set([
  "unreadable",
  "gone",
  "actionGone",
  "needsFolder",
  "offHere",
])

/** A schedule as the agenda reads it; `null` when it has no moment to show. */
const agendaScheduleOf = (entry: ScheduleEntry, world: ScheduleWorld): AgendaSchedule | null => {
  const document = entry.document
  if (document === null) return null
  const rings = !SILENT.has(world.stateOf(entry))
  return {
    name: entry.name,
    label: labelOf(entry),
    when: document.when,
    from: rings ? (entry.here?.from ?? null) : null,
  }
}

/** Where the keyboard is: a line of the agenda or of the list, by its place in its column. */
interface Cursor {
  readonly column: "agenda" | "list"
  readonly index: number
}

/** Back to every schedule. */
const BackLink = ({ onClick }: { readonly onClick: () => void }) => {
  const t = useT(ScheduleMessages)
  return (
    <div>
      <Button size="sm" variant="ghost" icon={ArrowLeft} onClick={onClick}>
        {t("list.back")}
      </Button>
    </div>
  )
}

/**
 * The sentences to click when nothing is scheduled: each fills the line, never creates. They name
 * the first action that runs in a workspace, and the first workspace.
 */
const Examples = ({
  world,
  onPick,
}: {
  readonly world: ScheduleWorld
  readonly onPick: (sentence: string) => void
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const workspace = world.workspaces?.[0]?.name
  if (workspace === undefined) return null
  const action = world.launchables?.find((one) => one.issues.length === 0)
  const sentences = [
    ...(action === undefined
      ? []
      : [t("example.weekday", { action: text(action.label), workspace })]),
    t("example.friday", { workspace }),
    t("example.monday", { workspace }),
  ]
  return (
    <ul className="flex flex-col items-start gap-1">
      {sentences.map((sentence) => (
        <li key={sentence}>
          <Button size="sm" variant="ghost" onClick={() => onPick(sentence)}>
            {sentence}
          </Button>
        </li>
      ))}
    </ul>
  )
}

/**
 * The schedules (`/p/schedules`, screen 1): one page. At its head, the line to write one as a
 * sentence (`n`). Under it, the agenda, from this morning to the week ahead, « now » in the middle;
 * on its right, every schedule (`/` filters), or the one open in its place (`?name=`), its form in
 * place (`&edit=1`). Below 900 px, the right column goes under the agenda. `j` `k` walk the lines,
 * `←` `→` change column, `↵` opens the run of a line or its schedule, `e` `r` `p` edit, run now
 * and pause the one the keyboard is on.
 */
export const SchedulesPage = () => {
  const t = useT(ScheduleMessages)
  const schedules = useAtomValue(schedulesAtom)
  const refresh = useAtomRefresh(schedulesAtom)
  const world = useScheduleWorld()
  const [query, update] = useRouteQuery(QUERY)
  const [turningOn, setTurningOn] = useState<ScheduleEntry | null>(null)
  const [sentence, setSentence] = useState("")
  const [days, setDays] = useState(AGENDA_DAYS)
  const [filter, setFilter] = useState("")
  const [cursor, setCursor] = useState<Cursor | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const words = useScheduleWords(world)

  const today = midnightOf(world.now, world.zone)
  const firings = useAtomValue(firingsAtom(today))
  const presence = useAtomValue(presenceAtom)
  const runs = useAtomValue(agendaRunsAtom)
  const preferences = useAtomValue(preferencesAtom)

  const open = (name: string | null, options: { edit?: boolean; pause?: boolean } = {}) =>
    update(
      () => ({
        name,
        edit: options.edit === true,
        pause: options.pause === true,
        write: false,
        say: null,
      }),
      { replace: false },
    )
  const focusLine = () => inputRef.current?.focus()

  // The line takes the focus as the page opens with nothing open, and when asked (`?write=1`).
  useEffect(() => {
    if (query.name === null && !query.edit) focusLine()
  }, [])
  useEffect(() => {
    if (!query.write) return
    // A proposal opened here brings its sentence: the line is filled with it, to read and change.
    if (query.say !== null) setSentence(query.say)
    focusLine()
    update((now) => ({ ...now, write: false, say: null }), { replace: true })
  }, [query.write])

  const all = AsyncResult.isSuccess(schedules) ? schedules.value : null
  const agendaSchedules = (all ?? []).flatMap((entry) => {
    const one = agendaScheduleOf(entry, world)
    return one === null ? [] : [one]
  })
  const agenda = agendaOf({
    schedules: agendaSchedules,
    firings: AsyncResult.isSuccess(firings) ? firings.value : [],
    runs: AsyncResult.isSuccess(runs) ? runs.value : [],
    now: world.now,
    zone: world.zone,
    days,
    presence: AsyncResult.isSuccess(presence) ? presence.value : null,
  })
  const agendaRows = agendaRowsOf(agenda)
  const listRows = listOrderOf((all ?? []).filter((entry) => matchesQuery(entry, filter, words)))
  const paneOpen = query.name !== null || query.edit
  const selectedRow = cursor?.column === "agenda" ? agendaRows[cursor.index] : undefined
  const selectedEntry = cursor?.column === "list" ? listRows[cursor.index] : undefined
  const selectedName = selectedRow?.name ?? selectedEntry?.name ?? null
  const selectedSchedule =
    selectedName === null ? undefined : all?.find((entry) => entry.name === selectedName)

  const openRow = (row: AgendaRow) => {
    if (row._tag === "Ran" && row.run !== null) navigate(`/runs/${row.run.id}`)
    else open(row.name)
  }

  // The line the keyboard is on takes the focus: `↵` opens it as a click does.
  useEffect(() => {
    const selector =
      selectedRow !== undefined
        ? `[data-agenda-row="${CSS.escape(rowKeyOf(selectedRow))}"]`
        : selectedEntry !== undefined
          ? `[data-schedule="${CSS.escape(selectedEntry.name)}"]`
          : null
    const element = selector === null ? null : document.querySelector(selector)
    if (element instanceof HTMLElement) element.focus()
  }, [cursor])

  const move = (by: number) =>
    setCursor((now) => {
      const column = now?.column ?? "agenda"
      const length = column === "agenda" ? agendaRows.length : listRows.length
      if (length === 0) return now
      const index = now === null ? 0 : Math.max(0, Math.min(length - 1, now.index + by))
      return { column, index }
    })
  const switchTo = (column: Cursor["column"]) =>
    setCursor((now) => {
      const length = column === "agenda" ? agendaRows.length : listRows.length
      if (length === 0) return now
      return { column, index: Math.min(now?.index ?? 0, length - 1) }
    })

  const group = ScheduleMessages.text("shortcut.group")
  useShortcut(
    {
      id: "schedules.new",
      keys: ["n"],
      scope: "list",
      group,
      label: ScheduleMessages.text("shortcut.new"),
      run: focusLine,
    },
    [],
  )
  useShortcut(
    {
      id: "schedules.next",
      keys: ["j"],
      scope: "list",
      group,
      label: ScheduleMessages.text("shortcut.next"),
      run: () => move(1),
    },
    [agendaRows.length, listRows.length],
  )
  useShortcut(
    {
      id: "schedules.previous",
      keys: ["k"],
      scope: "list",
      group,
      label: ScheduleMessages.text("shortcut.previous"),
      run: () => move(-1),
    },
    [agendaRows.length, listRows.length],
  )
  useShortcut(
    {
      id: "schedules.left",
      keys: ["arrowleft"],
      scope: "list",
      group,
      label: ScheduleMessages.text("shortcut.left"),
      run: () => switchTo("agenda"),
    },
    [agendaRows.length, listRows.length],
  )
  useShortcut(
    {
      id: "schedules.right",
      keys: ["arrowright"],
      scope: "list",
      group,
      label: ScheduleMessages.text("shortcut.right"),
      run: () => {
        if (!paneOpen) switchTo("list")
      },
    },
    [agendaRows.length, listRows.length, paneOpen],
  )
  const onLine = !paneOpen && selectedSchedule !== undefined
  const held = AsyncResult.isSuccess(preferences)
    ? aloneHeldUntil(preferences.value.automations, world.now)
    : null
  const loaded = loadableOf(schedules)

  const right = ((): ReactNode => {
    if (loaded._tag === "Loading") return <ListSkeleton />
    if (loaded._tag === "Failed" && all === null) {
      return (
        <ErrorState
          size="section"
          title={t("list.errorTitle")}
          message={loaded.error}
          onRetry={refresh}
        />
      )
    }
    const entries = all ?? []
    if (query.name === null && query.edit) {
      return (
        <div className="flex flex-col gap-4">
          <BackLink onClick={() => open(null)} />
          <h2 className="text-title font-semibold text-primary">{t("form.newTitle")}</h2>
          <ScheduleForm
            entry={null}
            world={world}
            onDone={(name) => open(name)}
            onCancel={() => open(null)}
          />
        </div>
      )
    }
    if (query.name !== null) {
      const entry = entries.find((one) => one.name === query.name)
      if (entry === undefined) {
        return (
          <EmptyState
            size="section"
            title={t("list.unknown", { name: query.name })}
            primary={
              <Button variant="secondary" onClick={() => open(null)}>
                {t("list.back")}
              </Button>
            }
          />
        )
      }
      return (
        <div className="flex flex-col gap-4">
          <BackLink onClick={() => open(null)} />
          {query.edit && entry.document !== null ? (
            <>
              <h2 className="text-title font-semibold text-primary">{labelOf(entry)}</h2>
              <ScheduleForm
                key={entry.name}
                entry={entry}
                world={world}
                onDone={(name) => open(name)}
                onCancel={() => open(entry.name)}
              />
            </>
          ) : (
            <SchedulePane
              key={entry.name}
              entry={entry}
              world={world}
              onEdit={() => open(entry.name, { edit: true })}
              onClose={() => open(null)}
              onTurnOn={setTurningOn}
              pauseAtOnce={query.pause}
              onPauseShown={() => update((now) => ({ ...now, pause: false }), { replace: true })}
            />
          )}
        </div>
      )
    }
    if (entries.length === 0) {
      return (
        <EmptyState
          size="section"
          icon={CalendarClock}
          title={t("list.empty")}
          description={t("list.emptyHelp")}
          secondary={
            <Examples
              world={world}
              onPick={(picked) => {
                setSentence(picked)
                focusLine()
              }}
            />
          }
        />
      )
    }
    return (
      <ScheduleList
        entries={entries}
        world={world}
        query={filter}
        onQuery={(next) => {
          setFilter(next)
          setCursor(null)
        }}
        selected={selectedEntry?.name ?? null}
        onTurnOn={setTurningOn}
      />
    )
  })()

  return (
    <Page
      width="full"
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <Button variant="secondary" icon={Plus} shortcut="n" onClick={focusLine}>
              {t("page.new")}
            </Button>
          }
        />
      }
    >
      <div className="flex w-full min-w-0 flex-col gap-6">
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
        <SentenceLine
          world={world}
          text={sentence}
          onText={setSentence}
          inputRef={inputRef}
          onCreated={(name) => open(name)}
        />
        <div
          className={`grid min-w-0 gap-8 ${
            paneOpen
              ? "min-[900px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
              : "min-[900px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
          }`}
        >
          <section aria-label={t("agenda.title")} className="min-w-0">
            {loaded._tag === "Loading" ? (
              <ListSkeleton />
            ) : (
              <div className="flex flex-col gap-2">
                {AsyncResult.isFailure(firings) || AsyncResult.isFailure(runs) ? (
                  <p className="px-2 text-small text-danger">{t("agenda.error")}</p>
                ) : null}
                <Agenda
                  days={agenda}
                  now={world.now}
                  focus={query.name}
                  selected={selectedRow === undefined ? null : rowKeyOf(selectedRow)}
                  onOpen={openRow}
                  onMore={() => setDays((now) => now + AGENDA_DAYS)}
                />
              </div>
            )}
          </section>
          <aside className="min-w-0">{right}</aside>
        </div>
      </div>
      {onLine && selectedSchedule !== undefined ? (
        <LineShortcuts
          entry={selectedSchedule}
          world={world}
          onEdit={() => open(selectedSchedule.name, { edit: true })}
          onPause={() => open(selectedSchedule.name, { pause: true })}
        />
      ) : null}
      <TurnOnDialog entry={turningOn} world={world} onClose={() => setTurningOn(null)} />
    </Page>
  )
}

/**
 * `e`, `r` and `p` on the schedule of the line the keyboard is on, while no schedule is open: the
 * pane registers its own.
 */
const LineShortcuts = ({
  entry,
  world,
  onEdit,
  onPause,
}: {
  readonly entry: ScheduleEntry
  readonly world: ScheduleWorld
  readonly onEdit: () => void
  readonly onPause: () => void
}) => {
  const launch = useLaunch()
  const group = ScheduleMessages.text("shortcut.group")
  useShortcut(
    {
      id: "schedules.lineEdit",
      keys: ["e"],
      scope: "list",
      group,
      label: ScheduleMessages.text("shortcut.edit"),
      run: () => {
        if (entry.document !== null) onEdit()
      },
    },
    [entry, onEdit],
  )
  useShortcut(
    {
      id: "schedules.lineRunNow",
      keys: ["r"],
      scope: "list",
      group,
      label: ScheduleMessages.text("shortcut.runNow"),
      run: () => {
        const input = world.launchInputOf(entry)
        if (input !== null) launch(input)
      },
    },
    [entry, world],
  )
  useShortcut(
    {
      id: "schedules.linePause",
      keys: ["p"],
      scope: "list",
      group,
      label: ScheduleMessages.text("shortcut.pause"),
      run: () => {
        if (entry.here?.on === true && entry.document !== null) onPause()
      },
    },
    [entry, onPause],
  )
  return null
}
