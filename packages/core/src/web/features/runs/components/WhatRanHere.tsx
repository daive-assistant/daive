import type { RunSummary, TargetRef } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  EmptyState,
  KindIcon,
  RelativeTime,
  Row,
  Section,
  SkeletonRow,
} from "@daive/sdk/ui"
import { hrefOf, loadableOf, RunStatusIcon, VerdictBadge } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { History, MessagesSquare } from "lucide-react"
import { useSubjectLook } from "../../catalog/index.ts"
import { ranHereAtom, ranHereKey } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { isPlainSession, ranHereRows, runRoute } from "../model/runsModel.ts"
import { useKindWord } from "./useKindWord.ts"

/** The kind of a run, its tile and its word ("Agent"). */
const KindWord = ({ run }: { readonly run: RunSummary }) => {
  const look = useSubjectLook()(run.subject)
  const word = useKindWord()(run.subject)
  return (
    <span className="flex items-center gap-1.5">
      <KindIcon icon={look.icon} tint={look.tint} size={16} label={word} />
      {word}
    </span>
  )
}

/** The plain sessions are left out, as on the runs list: a page lists its sessions. */
const shownRuns = (runs: ReadonlyArray<RunSummary>) => runs.filter((run) => !isPlainSession(run))

/**
 * `Host.WhatRanHere`: the runs on a target or that produced it (status icon and word, action,
 * verdict, kind, who when not me, when), steps indented under their run, then the sessions on its
 * branch, which are only guessed and say so.
 */
export const WhatRanHere = ({ target }: { readonly target: TargetRef }) => {
  const t = useT(RunsWebMessages)
  const state = loadableOf(useAtomValue(ranHereAtom(ranHereKey(target))))
  const ran =
    state._tag === "Ready" ? shownRuns(state.value.runs).length + state.value.guesses.length : 0
  return (
    <Section title={t("ranHere")} count={ran === 0 ? undefined : ran}>
      <AsyncContent
        state={state}
        skeleton={<SkeletonRow />}
        errorTitle={t("loadFailed")}
        isEmpty={(found) => shownRuns(found.runs).length === 0 && found.guesses.length === 0}
        empty={<EmptyState icon={History} size="inline" title={t("ranHereEmpty")} />}
      >
        {(found) => (
          <ul className="divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised shadow-xs">
            {ranHereRows(shownRuns(found.runs)).map(({ run, depth }) => (
              <li
                key={run.id}
                style={depth === 0 ? undefined : { marginLeft: `${depth}rem` }}
                className={depth === 0 ? undefined : "border-l border-default"}
              >
                <Row
                  href={hrefOf(runRoute(run.id))}
                  leading={
                    <RunStatusIcon
                      status={run.status}
                      abandoning={run.abandoning}
                      forMe={run.waitingForMe}
                    />
                  }
                  title={<TextView text={run.label} />}
                  badges={
                    run.result === null ? undefined : <VerdictBadge verdict={run.result.verdict} />
                  }
                  meta={[
                    <KindWord key="kind" run={run} />,
                    run.launchedBy._tag === "Me" ? null : (
                      <span key="by">{t(`launchedBy.${run.launchedBy._tag}`)}</span>
                    ),
                  ]}
                  trailing={<RelativeTime at={run.startedAt ?? run.createdAt} />}
                />
              </li>
            ))}
            {found.guesses.map((guess) => (
              <li key={guess.session}>
                <Row
                  href={hrefOf(`/sessions/${encodeURIComponent(guess.session)}`)}
                  leading={<MessagesSquare aria-hidden className="size-4 text-tertiary" />}
                  title={guess.title}
                  badges={
                    <Badge tone="neutral" variant="outline">
                      <span title={t("guessHint")}>{t("guess")}</span>
                    </Badge>
                  }
                  meta={<span className="font-mono text-mono-sm">{guess.branch}</span>}
                  trailing={<RelativeTime at={guess.updatedAt} />}
                />
              </li>
            ))}
          </ul>
        )}
      </AsyncContent>
    </Section>
  )
}
