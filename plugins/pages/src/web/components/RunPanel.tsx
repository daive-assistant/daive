import type { OutputSpec } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, Spinner } from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  OutputFields,
  RunWaits,
  runAtom,
  runMarkOf,
  StateMark,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, Ban, TriangleAlert } from "lucide-react"
import { PagesMessages } from "../../messages.ts"

/**
 * The run of a page's script, in place: what it asks me, then what it gave, or its error. `data`:
 * its outputs are the view's, so only what holds it back shows.
 */
export const RunPanel = ({
  id,
  outputs,
  data = false,
}: {
  readonly id: string
  readonly outputs: ReadonlyArray<OutputSpec>
  readonly data?: boolean
}) => {
  const t = useT(PagesMessages)
  const read = useAtomValue(runAtom(id))
  if (AsyncResult.isFailure(read)) {
    return (
      <Banner tone="danger" icon={TriangleAlert}>
        <span className="font-medium">{t("run.lost")}</span>{" "}
        <TextView text={causeTextOf(read.cause)} />
      </Banner>
    )
  }
  if (!AsyncResult.isSuccess(read)) {
    return (
      <p role="status" className="flex items-center gap-2 text-small text-secondary">
        <Spinner size={14} />
        {t("run.starting")}
      </p>
    )
  }
  const run = read.value
  if (data && run.status === "succeeded") return null
  const failed = run.status === "failed" || run.status === "interrupted"
  return (
    <section
      aria-label={t(data ? "run.data" : "run.title")}
      data-testid="page-run"
      className="flex flex-col gap-3 rounded-xl border border-default bg-raised p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="flex items-center gap-2">
          <StateMark {...runMarkOf(run)} />
          {data ? <span className="text-small text-secondary">{t("run.reading")}</span> : null}
        </span>
        <Button variant="ghost" size="sm" icon={ArrowUpRight} href={hrefOf(`/runs/${id}`)}>
          {t("run.open")}
        </Button>
      </div>
      <RunWaits run={id} compact />
      {failed ? (
        <Banner tone="danger" icon={TriangleAlert}>
          <span className="font-medium">
            {t(run.status === "failed" ? "run.failed" : "run.interrupted")}
          </span>
          {run.error === null ? null : (
            <span className="block break-words whitespace-pre-wrap">
              <TextView text={run.error} />
            </span>
          )}
        </Banner>
      ) : run.status === "cancelled" ? (
        <Banner tone="neutral" icon={Ban}>
          {t("run.stopped")}
        </Banner>
      ) : run.status !== "succeeded" ? null : outputs.length === 0 ? (
        <p className="text-small text-secondary">{t("run.noOutput")}</p>
      ) : (
        <OutputFields specs={outputs} outputs={run.outputs} />
      )}
    </section>
  )
}
