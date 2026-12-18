import type { Session } from "@daive/sdk/contracts"
import type { Text } from "@daive/sdk/i18n"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Checkbox,
  CopyButton,
  InlineNotice,
  Select,
  SkeletonText,
  Table,
} from "@daive/sdk/ui"
import { failureTextOf, heldSessionsAtom, loadableOf, navigate } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck, CircleX, Gauge } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import {
  closeSessionAtom,
  createSessionAtom,
  playConversationAtom,
  sandboxInfoAtom,
  sendToSessionAtom,
} from "../data/sandbox.ts"
import { DevtoolsWebMessages } from "../messages.ts"
import { outlineRedraws, watchRedraws } from "../model/redraws.ts"
import {
  blockOf,
  frameStatsOf,
  LONG_CONVERSATION_TITLE,
  MEASURES,
  type Measure,
  median,
  OPEN_TIMEOUT_MS,
  OPENINGS,
  openedAfter,
  openingRows,
  refreshRateOf,
  type SpeedRow,
  tableText,
  WRITERS,
  WRITING_CONVERSATION,
  WRITING_MESSAGE,
  WRITING_MS,
  WRITING_WORKSPACE,
  writingRows,
} from "../model/speed.ts"
import { Section } from "./Section.tsx"

/**
 * Whether this interface is a development build: Vite's flag, or its client on the page. Its
 * numbers would mislead, React in development being several times slower.
 */
const isDevelopmentBuild = (): boolean =>
  import.meta.env?.DEV === true || document.querySelector('script[src*="/@vite/client"]') !== null

/** The next frame, and the time it starts at. */
const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** A measure stopped, and why: what the tab says in place of its results. */
class Stopped extends Error {
  readonly why: Text | "hidden" | "notFound" | "timeout"
  constructor(why: Text | "hidden" | "notFound" | "timeout") {
    super("stopped")
    this.why = why
  }
}

/** Where a measure stands. */
type Run =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Writing"; readonly secondsLeft: number }
  | { readonly _tag: "Opening"; readonly done: number }
  | {
      readonly _tag: "Done"
      readonly rows: ReadonlyArray<SpeedRow>
      readonly hz: number | null
      readonly width: number
      readonly height: number
    }
  | { readonly _tag: "Stopped"; readonly why: Text | "hidden" | "notFound" | "timeout" }

/**
 * "Speed": two measures of the page, on a built interface only (`daive sandbox --built`), each
 * against `BUDGETS`. "Three sessions write at once" holds three new sessions in the workspace
 * `api`, plays `writing` in each, opens the first one and counts the frames and the finished nodes
 * redrawn for ten seconds, then closes them; "Open a long conversation" opens `heavy`'s
 * conversation of 2 000 entries three times and keeps the median. A measure whose tab went behind
 * is thrown away. "Show what redraws" outlines what the page draws again, measuring or not.
 */
export const SpeedTab = () => {
  const t = useT(DevtoolsWebMessages)
  const info = useAtomValue(sandboxInfoAtom)
  const refresh = useAtomRefresh(sandboxInfoAtom)
  return (
    <AsyncContent
      state={loadableOf(info)}
      skeleton={<SkeletonText lines={4} />}
      errorTitle={t("sandboxFailed")}
      onRetry={refresh}
    >
      {(sandbox) => <Speed profile={sandbox.profile} />}
    </AsyncContent>
  )
}

const Speed = ({ profile }: { readonly profile: string }) => {
  const t = useT(DevtoolsWebMessages)
  const [measure, setMeasure] = useState<Measure>("writing")
  const [run, setRun] = useState<Run>({ _tag: "Idle" })
  const [showRedraws, setShowRedraws] = useState(false)
  const playConversation = useAtomSet(playConversationAtom, { mode: "promiseExit" })
  const createSession = useAtomSet(createSessionAtom, { mode: "promiseExit" })
  const sendToSession = useAtomSet(sendToSessionAtom, { mode: "promiseExit" })
  const closeSession = useAtomSet(closeSessionAtom, { mode: "promiseExit" })
  const sessions = useAtomValue(heldSessionsAtom)
  // The sessions as they are now, read by a measure under way.
  const latest = useRef<ReadonlyArray<Session>>([])
  latest.current = AsyncResult.isSuccess(sessions) ? sessions.value : latest.current
  const development = isDevelopmentBuild()
  const block = blockOf({ development, measure, profile })
  const measuring = run._tag === "Writing" || run._tag === "Opening"

  useEffect(() => {
    if (!showRedraws) return
    return outlineRedraws(
      document.body,
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    )
  }, [showRedraws])

  /**
   * The frames of a measure, which fails once the browser tab went behind: a tab behind draws no
   * frame, so the wait for the next one ends there.
   */
  const watchFront = () => {
    let fail: (error: Stopped) => void = () => {}
    const lost = new Promise<never>((_, reject) => {
      fail = reject
    })
    lost.catch(() => {})
    const changed = () => {
      if (document.visibilityState !== "visible") fail(new Stopped("hidden"))
    }
    changed()
    document.addEventListener("visibilitychange", changed)
    return {
      frame: (): Promise<number> => Promise.race([nextFrame(), lost]),
      stop: () => document.removeEventListener("visibilitychange", changed),
    }
  }

  const measureWriting = async (): Promise<Run> => {
    const writers: Array<string> = []
    const front = watchFront()
    try {
      for (let index = 0; index < WRITERS; index++) {
        const played = await playConversation({ payload: { conversation: WRITING_CONVERSATION } })
        if (Exit.isFailure(played)) throw new Stopped(failureTextOf(played) ?? "notFound")
        const created = await createSession({
          payload: { workspace: WRITING_WORKSPACE, title: `Speed ${index + 1}` },
        })
        if (Exit.isFailure(created)) throw new Stopped(failureTextOf(created) ?? "notFound")
        writers.push(created.value.id)
        const sent = await sendToSession({
          payload: { id: created.value.id, text: WRITING_MESSAGE },
        })
        if (Exit.isFailure(sent)) throw new Stopped(failureTextOf(sent) ?? "notFound")
      }
      navigate(`/sessions/${writers[0]}`)
      await front.frame()
      const redraws = watchRedraws(document.body)
      const deltas: Array<number> = []
      try {
        const start = await front.frame()
        let last = start
        let resentAt = start
        while (last - start < WRITING_MS) {
          const now = await front.frame()
          deltas.push(now - last)
          last = now
          setRun({
            _tag: "Writing",
            secondsLeft: Math.max(0, Math.ceil((WRITING_MS - (now - start)) / 1000)),
          })
          // A writer that is done writes again, so that three write until the end.
          if (now - resentAt > 500) {
            resentAt = now
            for (const session of latest.current) {
              if (writers.includes(session.id) && session.status === "idle") {
                void sendToSession({ payload: { id: session.id, text: WRITING_MESSAGE } })
              }
            }
          }
        }
      } finally {
        redraws.stop()
      }
      return {
        _tag: "Done",
        rows: writingRows(frameStatsOf(deltas), redraws.redrawn()),
        hz: refreshRateOf(deltas),
        width: window.innerWidth,
        height: window.innerHeight,
      }
    } finally {
      front.stop()
      for (const id of writers) void closeSession({ payload: { id, worktree: "keep" } })
    }
  }

  const measureOpening = async (): Promise<Run> => {
    const long = latest.current.find((session) => session.title === LONG_CONVERSATION_TITLE)
    if (long === undefined) throw new Stopped("notFound")
    const front = watchFront()
    const deltas: Array<number> = []
    const times: Array<number> = []
    try {
      for (let done = 1; done <= OPENINGS; done++) {
        setRun({ _tag: "Opening", done })
        navigate("/")
        await sleep(300)
        let lastChange = performance.now()
        const observer = new MutationObserver((records) => {
          if (records.some((record) => !isDevtools(record.target))) lastChange = performance.now()
        })
        observer.observe(document.body, { childList: true, subtree: true, characterData: true })
        try {
          const start = performance.now()
          lastChange = start
          navigate(`/sessions/${long.id}`)
          let last = start
          for (;;) {
            const now = await front.frame()
            deltas.push(now - last)
            last = now
            const opened =
              document.querySelector('[role="log"]') === null
                ? null
                : openedAfter(start, lastChange, now)
            if (opened !== null) {
              times.push(opened)
              break
            }
            if (now - start > OPEN_TIMEOUT_MS) throw new Stopped("timeout")
          }
        } finally {
          observer.disconnect()
        }
      }
    } finally {
      front.stop()
    }
    return {
      _tag: "Done",
      rows: openingRows(median(times) ?? 0),
      hz: refreshRateOf(deltas),
      width: window.innerWidth,
      height: window.innerHeight,
    }
  }

  const start = () =>
    void (async () => {
      setRun(
        measure === "writing"
          ? { _tag: "Writing", secondsLeft: WRITING_MS / 1000 }
          : { _tag: "Opening", done: 1 },
      )
      try {
        setRun(measure === "writing" ? await measureWriting() : await measureOpening())
      } catch (error) {
        setRun({ _tag: "Stopped", why: error instanceof Stopped ? error.why : "timeout" })
      }
    })()

  const metricWord = (row: SpeedRow): string =>
    row.metric === "framesUnder17ms"
      ? t("metricFramesUnder17ms")
      : row.metric === "longestFrameMs"
        ? t("metricLongestFrameMs")
        : row.metric === "finishedNodesRedrawn"
          ? t("metricFinishedNodesRedrawn")
          : t("metricOpenMs")
  const shownValue = (row: SpeedRow, value: number): string =>
    row.metric === "framesUnder17ms"
      ? t("valuePercent", { ratio: value })
      : row.metric === "finishedNodesRedrawn"
        ? t("valueCount", { count: value })
        : t("valueMs", { ms: value })
  const limitOf = (row: SpeedRow): string =>
    row.bound === "atLeast"
      ? t("atLeast", { value: shownValue(row, row.limit) })
      : t("atMost", { value: shownValue(row, row.limit) })

  return (
    <div className="flex flex-col gap-6">
      <Section title={t("tabSpeed")} help={t("speedIntro")}>
        <div className="flex items-center gap-2">
          <Select<Measure>
            aria-label={t("speedWhich")}
            size="sm"
            className="min-w-0 flex-1"
            value={measure}
            disabled={measuring}
            options={MEASURES.map((value) => ({
              value,
              label: value === "writing" ? t("measureWriting") : t("measureOpening"),
            }))}
            onChange={(value) => {
              setMeasure(value)
              setRun({ _tag: "Idle" })
            }}
          />
          {block === "development" ? null : (
            <Button
              size="sm"
              variant="secondary"
              icon={Gauge}
              pending={measuring}
              disabledReason={block === null ? undefined : t("speedNoLongConversation")}
              onClick={start}
            >
              {t("measure")}
            </Button>
          )}
        </div>
        {block === null ? null : (
          <InlineNotice tone="warning">
            {block === "development" ? t("speedDevelopment") : t("speedNoLongConversation")}
          </InlineNotice>
        )}
        <p role="status" className="text-secondary text-small">
          {run._tag === "Writing"
            ? t("speedMeasuring", { seconds: run.secondsLeft })
            : run._tag === "Opening"
              ? t("speedOpening", { done: run.done, total: OPENINGS })
              : null}
        </p>
        {run._tag === "Stopped" ? (
          <div role="alert">
            <InlineNotice tone="danger">
              {run.why === "hidden" ? (
                t("speedHidden")
              ) : run.why === "notFound" ? (
                t("speedNotFound")
              ) : run.why === "timeout" ? (
                t("speedOpenTimeout")
              ) : (
                <>
                  {t("speedFailed")} <TextView text={run.why} />
                </>
              )}
            </InlineNotice>
          </div>
        ) : null}
      </Section>
      {run._tag === "Done" ? (
        <Section title={t("speedResults")}>
          <Table
            label={t("speedResults")}
            columns={[
              { key: "verdict", label: t("columnVerdict") },
              { key: "measure", label: t("columnMeasure") },
              { key: "value", label: t("columnValue") },
              { key: "limit", label: t("columnLimit") },
            ]}
            rows={run.rows.map((row) => ({
              verdict: (
                <span
                  className={`inline-flex items-center gap-1 ${row.within ? "text-success" : "text-danger"}`}
                >
                  {row.within ? (
                    <CircleCheck aria-hidden className="size-4" />
                  ) : (
                    <CircleX aria-hidden className="size-4" />
                  )}
                  {row.within ? t("within") : t("over")}
                </span>
              ),
              measure: metricWord(row),
              value: shownValue(row, row.value),
              limit: limitOf(row),
            }))}
          />
          <div className="flex items-center justify-between gap-2">
            <p className="text-secondary text-small">
              {t("speedFootnote", { width: run.width, height: run.height, hz: run.hz ?? 0 })}
            </p>
            <CopyButton
              variant="secondary"
              label={t("copyTable")}
              value={() =>
                tableText(
                  [t("columnVerdict"), t("columnMeasure"), t("columnValue"), t("columnLimit")],
                  run.rows.map((row) => [
                    row.within ? t("within") : t("over"),
                    metricWord(row),
                    shownValue(row, row.value),
                    limitOf(row),
                  ]),
                )
              }
            />
          </div>
        </Section>
      ) : null}
      <Checkbox
        checked={showRedraws}
        onChange={setShowRedraws}
        label={t("showRedraws")}
        description={t("showRedrawsHelp")}
      />
    </div>
  )
}

/** Whether `node` is in the Devtools' own panel, whose changes are not the page's. */
const isDevtools = (node: Node): boolean =>
  (node instanceof Element ? node : node.parentElement)?.closest("#daive-devtools") != null
