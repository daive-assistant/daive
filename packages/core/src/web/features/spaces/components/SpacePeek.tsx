import type { SpaceSummary } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { GroupLabel, RelativeTime } from "@daive/sdk/ui"
import { runMarkOf, StateMark } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import type { ReactNode } from "react"
import { openSpacesAtom, peekedAtom, spaceViewAtom, waitingInAtom } from "../data/spaces.ts"
import { SpacesWebMessages } from "../messages.ts"
import { isLive } from "../model/board.ts"
import { NewsWords } from "./LivePanel.tsx"

/** How many lines each part shows: a glance, not a page. */
const LINES = 5

const Part = ({ title, children }: { readonly title: string; readonly children: ReactNode }) => (
  <section className="flex min-w-0 flex-col gap-1.5">
    <GroupLabel>{title}</GroupLabel>
    <ul className="flex flex-col gap-1.5">{children}</ul>
  </section>
)

const Peek = ({ summary }: { readonly summary: SpaceSummary }) => {
  const t = useT(SpacesWebMessages)
  const { space } = summary
  const read = useAtomValue(spaceViewAtom(space.id))
  const waiting = useAtomValue(waitingInAtom(space.id))
  const view = AsyncResult.isSuccess(read) ? read.value : null
  const running = view?.runs.filter((run) => isLive(run) && !run.waitingForMe) ?? []
  const news = view?.news ?? []
  return (
    <div
      role="dialog"
      aria-label={space.name}
      className="flex max-h-[70vh] w-full max-w-xl flex-col gap-5 overflow-hidden rounded-2xl bg-overlay p-5 shadow-lg ring-1 ring-default"
    >
      <h2 className="truncate text-title font-semibold text-primary">{space.name}</h2>
      {waiting.length === 0 && running.length === 0 && news.length === 0 ? (
        <p className="text-body text-secondary">{t("peek.quiet")}</p>
      ) : null}
      {waiting.length === 0 ? null : (
        <Part title={t("peek.waiting")}>
          {waiting.slice(0, LINES).map(({ item }) => (
            <li key={item.id} className="flex min-w-0 flex-col">
              <span className="truncate text-body font-medium text-primary">
                <TextView text={item.title} />
              </span>
              <span className="truncate text-small text-waiting">
                <TextView text={item.why} />
              </span>
            </li>
          ))}
        </Part>
      )}
      {running.length === 0 ? null : (
        <Part title={t("peek.running")}>
          {running.slice(0, LINES).map((run) => (
            <li key={run.id} className="flex min-w-0 items-center gap-2 text-body text-primary">
              <StateMark {...runMarkOf(run)} iconOnly />
              <span className="truncate">
                <TextView text={run.label} />
              </span>
              <span className="min-w-0 truncate text-small text-tertiary">
                {run.now === null ? (
                  Object.values(run.targets)
                    .flat()
                    .map((target) => target.label)
                    .join(", ")
                ) : (
                  <TextView text={run.now} />
                )}
              </span>
            </li>
          ))}
        </Part>
      )}
      {news.length === 0 ? null : (
        <Part title={t("peek.news")}>
          {news.slice(0, LINES).map((one) => (
            <li
              key={one.id}
              className="flex min-w-0 items-baseline gap-2 text-small text-secondary"
            >
              {one.target === null ? null : (
                <span className="shrink-0 font-mono text-mono-sm text-primary">
                  {one.target.ref.label}
                </span>
              )}
              <span className="min-w-0 flex-1 truncate">
                <NewsWords news={one} />
              </span>
              <RelativeTime at={one.at} className="shrink-0 text-caption text-tertiary" />
            </li>
          ))}
        </Part>
      )}
    </div>
  )
}

/** The space whose key I hold, over the page: let go, and I am back where I was. */
export const SpacePeek = () => {
  const id = useAtomValue(peekedAtom)
  const summary = useAtomValue(openSpacesAtom).find(({ space }) => space.id === id)
  return summary === undefined ? null : (
    <div className="pointer-events-none fixed inset-0 z-50 flex items-start justify-center bg-scrim p-4 pt-24">
      <Peek summary={summary} />
    </div>
  )
}
