import { TextView, useT } from "@daive/sdk/i18n/react"
import { Badge, Button } from "@daive/sdk/ui"
import { causeTextOf, hrefOf } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { FileWarning, Hash } from "lucide-react"
import { useId } from "react"
import { SlackMessages } from "../../messages.ts"
import { channelRoute, FOLLOW_ROUTE, type WatchView } from "../../shared/index.ts"
import { watchesAtom } from "../data/slack.ts"
import { proposedOf } from "../model/watch.ts"
import { StatusMark } from "./StatusMark.tsx"
import { useWatch } from "./useWatch.ts"

const LINK = "min-w-0 truncate rounded-sm font-medium text-primary hover:underline"

const Followed = ({ watch, placed }: { readonly watch: WatchView; readonly placed: boolean }) => {
  const t = useT(SlackMessages)
  const { name, status, now } = useWatch(watch, placed)
  const replies = proposedOf(watch).length
  return (
    <li
      data-followed={watch.channel}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-1 text-small text-secondary"
    >
      <a href={hrefOf(channelRoute(watch.channel))} className={LINK}>
        {name}
      </a>
      {status === null ? null : <StatusMark status={status} />}
      <span>
        {watch.brief === null
          ? t("followed.noBrief")
          : t("followed.updated", { at: watch.brief.at, now })}
      </span>
      {replies === 0 ? null : (
        <Badge tone="waiting">{t("followed.replies", { count: replies })}</Badge>
      )}
    </li>
  )
}

/**
 * The channels I follow, under the feed: it takes its room from the end of what is shown, so that
 * what I read stays where it is as rows come and go.
 */
export const FollowedStrip = ({ placed }: { readonly placed: boolean }) => {
  const t = useT(SlackMessages)
  const title = useId()
  const read = useAtomValue(watchesAtom)
  const view = AsyncResult.isSuccess(read) ? read.value : null
  return (
    <section
      aria-labelledby={title}
      data-followed-strip=""
      className="flex max-h-[35%] shrink-0 flex-col gap-1 overflow-y-auto border-t border-default bg-raised px-5 py-3 lg:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={title} className="text-body font-medium text-primary">
          {t("followed.title")}
        </h2>
        <Button size="sm" icon={Hash} shortcut="f" showShortcut href={hrefOf(FOLLOW_ROUTE)}>
          {t("follow.title")}
        </Button>
      </div>
      {AsyncResult.isFailure(read) ? (
        <p className="text-small text-danger">
          {t("followed.error")}: <TextView text={causeTextOf(read.cause)} />
        </p>
      ) : null}
      {view === null ? null : view.watches.length + view.unreadable.length === 0 ? (
        <p className="text-small text-secondary">{t("followed.none")}</p>
      ) : (
        <ul className="flex min-w-0 flex-col">
          {view.watches.map((watch) => (
            <Followed key={watch.channel} watch={watch} placed={placed} />
          ))}
          {view.unreadable.map(({ id }) => (
            <li
              key={id}
              data-followed={id}
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-1 text-small text-danger"
            >
              <a href={hrefOf(channelRoute(id))} className={LINK}>
                {id}
              </a>
              <span className="inline-flex items-center gap-1">
                <FileWarning aria-hidden className="size-3.5" />
                {t("watch.unreadable")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
