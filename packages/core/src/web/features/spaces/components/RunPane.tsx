import type { Run, RunSummary, SpaceView } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { IconButton, SegmentedControl } from "@daive/sdk/ui"
import { hrefOf, runAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, MessageSquare, Workflow } from "lucide-react"
import { useState } from "react"
import { OutputCard, RunMoves, RunStateBanner, RunTile, runRoute } from "../../runs/index.ts"
import { SessionTile } from "../../sessions/index.ts"
import { waitingInAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import type { Place } from "../model/places.ts"
import { ClosePane } from "./Pane.tsx"

const RUN = "run"

/** Stopped on something: said over its conversation too, with what I can do about it. */
const inTrouble = (run: Run) => run.status === "failed" || run.status === "interrupted"

/**
 * What the run's page says and does, in place: why it stopped or what holds it, what it gave back,
 * its moves. What it asks me is in its tile already.
 */
const RunHead = ({ run }: { readonly run: Run }) => (
  <div className="flex shrink-0 flex-col gap-2 px-2 pb-2">
    {run.status === "waiting" ? null : <RunStateBanner run={run} />}
    <div className="flex flex-wrap items-center justify-end gap-1.5">
      <RunMoves run={run} size="sm" />
    </div>
  </div>
)

/**
 * A run in a space: its conversation where I answer it, or the run itself (what it waits for, its
 * steps). It opens on the conversation meant, else on the one that waits for me (a step's too),
 * else on its only one, else on the run.
 */
export const RunPane = ({
  place,
  space,
  view,
  onClose,
}: {
  readonly place: Extract<Place, { readonly _tag: "Run" }>
  readonly space: string
  readonly view: SpaceView
  readonly onClose: () => void
}) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const { id } = place
  const read = useAtomValue(runAtom(id))
  // Just launched, the space may not list it yet: the run itself says its sessions.
  const whole = AsyncResult.isSuccess(read) ? read.value : null
  const run: Pick<RunSummary, "label" | "sessions"> | undefined =
    view.runs.find((one) => one.id === id) ?? whole ?? undefined
  const sessions = run?.sessions ?? []
  const asking = useAtomValue(waitingInAtom(space)).flatMap(({ place: at }) =>
    at._tag === "Run" && at.id === id && at.session !== undefined ? [at.session] : [],
  )
  // What it opened on stays once I answered: only a pick of mine, or the next `.`, changes it.
  const [picked, setPicked] = useState<string | null>(place.session ?? asking[0] ?? null)
  const [from, setFrom] = useState(place)
  if (from !== place) {
    setFrom(place)
    if (place.session !== undefined) setPicked(place.session)
  }
  const [only] = sessions
  const shown = picked ?? (sessions.length === 1 && only !== undefined ? only : RUN)
  // The last ones, and those of its steps that ask me: the run's own tile lists every step.
  const offered = [
    ...new Set([...sessions.slice(-4), ...asking, ...(shown === RUN ? [] : [shown])]),
  ]
  const switcher =
    offered.length === 0 ? null : (
      <SegmentedControl
        size="sm"
        aria-label={run === undefined ? t("showRun") : text(run.label)}
        value={shown}
        onChange={setPicked}
        options={[
          { value: RUN, label: t("showRun"), icon: Workflow, iconOnly: true },
          ...offered.map((session, index) => ({
            value: session,
            label: offered.length === 1 ? t("showSession") : t("session", { n: index + 1 }),
            icon: MessageSquare,
            iconOnly: true,
          })),
        ]}
      />
    )
  const actions = (
    <>
      {switcher}
      <IconButton
        size="sm"
        icon={ArrowUpRight}
        label={t("openPage")}
        data-leaves
        href={hrefOf(shown === RUN ? runRoute(id) : `/sessions/${shown}`)}
      />
      <ClosePane onClose={onClose} />
    </>
  )
  return (
    <section
      aria-label={run === undefined ? t("showRun") : undefined}
      className="flex h-full min-h-0 flex-col p-2"
    >
      {run === undefined ? null : (
        <h2 className="sr-only">
          <TextView text={run.label} />
        </h2>
      )}
      {whole !== null && (shown === RUN || inTrouble(whole)) ? <RunHead run={whole} /> : null}
      {whole !== null &&
      shown === RUN &&
      whole.outputForm !== null &&
      whole.status === "succeeded" ? (
        <div className="max-h-1/2 shrink-0 overflow-y-auto px-2 pb-2">
          <OutputCard run={whole} drawn={whole.outputForm} />
        </div>
      ) : null}
      <div className="min-h-0 flex-1">
        {shown === RUN ? (
          <RunTile run={id} actions={actions} fills />
        ) : (
          <SessionTile key={shown} session={shown} actions={actions} fills />
        )}
      </div>
    </section>
  )
}
