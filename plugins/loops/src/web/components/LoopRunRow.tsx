import { isEnded } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button, Elapsed, KindIcon, RelativeTime, TwoStepButton } from "@daive/sdk/ui"
import { hrefOf, RunStatusBadge, TargetChip, useFailureText } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import type { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Folder, Play, Repeat, RotateCcw, Square } from "lucide-react"
import { useState } from "react"
import { LoopsMessages } from "../../messages.ts"
import { lastRoundOf, spentUsd } from "../../shared/loop.ts"
import { parseUntil } from "../../shared/until.ts"
import { loopRunAtom, orderLoopAtom, resumeRunAtom, stopRunAtom } from "../data/atoms.ts"
import {
  asksMe,
  nameOf,
  progressOf,
  type LoopRow as Row,
  startsAgainHere,
  titleOf,
} from "../model/list.ts"
import { newRoute } from "../routes.ts"
import { SmallPulse } from "./SmallPulse.tsx"

/** What I can do on a loop from its line: go on, resume, stop, start it again. */
const RowActions = ({
  row,
  asking,
  onRefused,
}: {
  readonly row: Row
  /** It waits on a question of its own, which Go on answers. */
  readonly asking: boolean
  readonly onRefused: (why: string | null) => void
}) => {
  const t = useT(LoopsMessages)
  const { run } = row
  const failure = useFailureText()
  const order = useAtomSet(orderLoopAtom, { mode: "promiseExit" })
  const resume = useAtomSet(resumeRunAtom, { mode: "promiseExit" })
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const act = async (call: () => Promise<Exit.Exit<unknown, unknown>>) => {
    if (pending) return
    setPending(true)
    onRefused(null)
    onRefused(failure(await call()))
    setPending(false)
  }
  const resumable = run.status === "interrupted" || (run.status === "failed" && asksMe(run))
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
      {asking ? (
        <Button
          variant="primary"
          size="sm"
          icon={Play}
          pending={pending}
          onClick={() => void act(() => order({ payload: { run: run.id, order: "goOn" } }))}
        >
          {t("row.goOn")}
        </Button>
      ) : null}
      {resumable ? (
        <Button
          variant="primary"
          size="sm"
          icon={Play}
          pending={pending}
          onClick={() => void act(() => resume({ payload: { id: run.id } }))}
        >
          {t("row.resume")}
        </Button>
      ) : null}
      {isEnded(run.status) ? null : (
        <TwoStepButton
          label={t("row.stop")}
          confirmLabel={t("row.stopSure")}
          icon={Square}
          pending={pending && !asking && !resumable}
          onConfirm={() => void act(() => stop({ payload: { id: run.id } }))}
        />
      )}
      {startsAgainHere(run) ? (
        <Button variant="secondary" size="sm" icon={RotateCcw} href={hrefOf(newRoute(run.id))}>
          {t("row.again")}
        </Button>
      ) : null}
      <Button variant="secondary" size="sm" href={hrefOf(`/runs/${run.id}`)}>
        {t("row.open")}
      </Button>
    </div>
  )
}

/** A run of a loop: its goal, where it works, where it stands, its small pulse, what I can do. */
export const LoopRunRow = ({ row }: { readonly row: Row }) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  const { run, head } = row
  const read = useAtomValue(loopRunAtom(run.id))
  const loop = AsyncResult.isSuccess(read) ? read.value : null
  const [refused, setRefused] = useState<string | null>(null)
  const until = head?.until == null ? null : parseUntil(head.until)
  const progress = loop === null ? null : progressOf(loop, until)
  const rounds = loop === null ? 0 : lastRoundOf(loop)
  const ended = isEnded(run.status)
  const asking = loop?.ask != null && asksMe(run)
  const usd = loop === null ? 0 : spentUsd(loop)
  const name = nameOf(run)
  const [target] = Object.values(run.targets).flat()
  const title = head === undefined ? "" : titleOf(head.goal)
  return (
    <li
      data-run={run.id}
      className="flex flex-col gap-2 rounded-xl border border-default bg-raised px-4 py-3 shadow-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3">
        <KindIcon icon={Repeat} tint="aqua" size={36} label={t("kind")} />
        <div className="flex min-w-60 flex-1 flex-col gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <a
              href={hrefOf(`/runs/${run.id}`)}
              className="truncate rounded-sm text-body font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-focus"
            >
              {name ?? (title === "" ? t("row.noGoal") : title)}
            </a>
            <span className="shrink-0">
              <RunStatusBadge
                status={run.status}
                abandoning={run.abandoning}
                forMe={asksMe(run)}
                paused={run.paused}
              />
            </span>
          </div>
          {name === null || title === "" ? null : (
            <p className="truncate text-small text-secondary">{title}</p>
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small text-secondary tabular-nums">
            {target === undefined ? (
              <span className="inline-flex items-center gap-1">
                <Folder aria-hidden className="size-3.5" />
                {run.placement.path.split("/").at(-1)}
              </span>
            ) : (
              <TargetChip target={{ kind: target.kind, id: target.id }} label={target.label} />
            )}
            {rounds === 0 ? null : (
              <span>{ended ? t("row.rounds", { n: rounds }) : t("row.round", { n: rounds })}</span>
            )}
            {progress !== null ? (
              <span>
                <span className="font-medium text-primary">
                  {progress.from === null
                    ? progress.to
                    : t("row.from", { from: progress.from, to: progress.to })}
                </span>
                {" · "}
                {t("row.goal", { goal: progress.goal })}
              </span>
            ) : head === undefined ? null : head.check === null ? (
              <span>{t("row.watch")}</span>
            ) : (
              <code className="max-w-60 truncate font-mono text-mono-sm">{head.check}</code>
            )}
            {usd === 0 ? null : <span>{f.usd(usd)}</span>}
            {ended ? (
              <>
                {run.startedAt === null || run.endedAt === null ? null : (
                  <span>{f.duration(run.endedAt - run.startedAt)}</span>
                )}
                <RelativeTime at={run.endedAt ?? run.createdAt} />
              </>
            ) : (
              <Elapsed from={run.startedAt ?? run.createdAt} />
            )}
          </div>
        </div>
        {loop === null ? null : <SmallPulse loop={loop} until={until} />}
        <RowActions row={row} asking={asking} onRefused={setRefused} />
      </div>
      {refused === null ? null : (
        <p role="alert" className="text-small text-danger">
          {refused}
        </p>
      )}
    </li>
  )
}
