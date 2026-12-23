import type { SpaceNews, TargetKindInfo } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Button, EmptyState, IconButton, RelativeTime } from "@daive/sdk/ui"
import { catalogValueAtom, useTargetKindIcon } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Activity, Radio, X } from "lucide-react"
import { SpacesWebMessages } from "../messages.ts"
import type { Place } from "../model/places.ts"

/** What happened, in words: a stage by its name, the rest as its kind says it. */
export const NewsWords = ({ news }: { readonly news: SpaceNews }) => {
  const t = useT(SpacesWebMessages)
  const text = useText()
  const catalog = useAtomValue(catalogValueAtom)
  const kind: TargetKindInfo | undefined = catalog?.targetKinds.find(
    (one) => one.kind === news.target?.ref.kind,
  )
  const stage = kind?.stages.find((one) => one.id === news.stage)
  if (stage !== undefined) return t("moved", { stage: text(stage.label) })
  switch (news.name) {
    case "core.space.arrived":
      return t("arrived")
    case "core.space.left":
      return t("left")
    default:
      return text(news.label)
  }
}

/** One line of what happened: to what, what, when. It opens the thing, or the run. */
export const NewsRow = ({
  news,
  fresh,
  onOpen,
}: {
  readonly news: SpaceNews
  /** It happened while I was away. */
  readonly fresh: boolean
  readonly onOpen: (place: Place) => void
}) => {
  const iconOf = useTargetKindIcon()
  const { run, target } = news
  const Icon = target === null ? Activity : iconOf(target.ref.kind)
  const place: Place | null =
    run !== null
      ? { _tag: "Run", id: run.id }
      : target !== null
        ? { _tag: "Target", target: { kind: target.ref.kind, id: target.ref.id } }
        : null
  const body = (
    <>
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span
            className={`min-w-0 truncate text-body ${fresh ? "font-medium text-primary" : "text-secondary"}`}
          >
            <NewsWords news={news} />
          </span>
          <RelativeTime at={news.at} className="ml-auto shrink-0 text-caption text-tertiary" />
        </span>
        <span className="flex min-w-0 items-baseline gap-1.5 text-small text-tertiary">
          {run !== null ? (
            <span className="truncate">
              <TextView text={run.label} />
            </span>
          ) : null}
          {target === null ? null : (
            <>
              <span className="shrink-0 font-mono text-mono-sm">{target.ref.label}</span>
              {run === null ? <span className="truncate">{target.title}</span> : null}
            </>
          )}
        </span>
      </span>
      {fresh ? (
        <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
      ) : null}
    </>
  )
  const look = "flex w-full min-w-0 items-start gap-2.5 rounded-md px-2 py-1.5 text-left"
  return place === null ? (
    <div className={look}>{body}</div>
  ) : (
    <button
      type="button"
      onClick={() => onOpen(place)}
      className={`${look} hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus`}
    >
      {body}
    </button>
  )
}

/** What happens in the space, as it happens, the newest first. */
export const LivePanel = ({
  news,
  since,
  onOpen,
  onClose,
}: {
  readonly news: ReadonlyArray<SpaceNews>
  /** When I left it last: what came since is marked; `null` for none. */
  readonly since: number | null
  readonly onOpen: (place: Place) => void
  readonly onClose: () => void
}) => {
  const t = useT(SpacesWebMessages)
  return (
    <aside aria-label={t("live")} className="flex h-full min-w-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-subtle pr-2 pl-4">
        <Radio aria-hidden className="size-4 text-tertiary" />
        <h2 className="flex-1 text-body font-semibold text-primary">{t("live")}</h2>
        <IconButton size="sm" icon={X} label={t("close")} onClick={onClose} />
      </header>
      {news.length === 0 ? (
        <EmptyState
          size="section"
          icon={Radio}
          title={t("liveEmpty")}
          description={t("liveEmptyHelp")}
        />
      ) : (
        <ul
          aria-live="polite"
          aria-relevant="additions"
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2"
        >
          {news.map((one) => (
            <li key={one.id}>
              <NewsRow news={one} fresh={since !== null && one.at > since} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}

/** Back after a while: how much happened, and the way to it. */
export const AwayStrip = ({
  news,
  since,
  onSee,
  onDismiss,
}: {
  readonly news: ReadonlyArray<SpaceNews>
  readonly since: number
  readonly onSee: () => void
  readonly onDismiss: () => void
}) => {
  const t = useT(SpacesWebMessages)
  const f = useFormatters()
  const [last] = news
  return (
    <div
      role="status"
      className="flex shrink-0 items-center gap-3 border-b border-subtle bg-canvas px-4 py-1.5 text-small text-secondary"
    >
      <span className="shrink-0 font-medium text-primary">
        {t("away", { count: news.length, since })}
      </span>
      {last === undefined ? null : (
        <span className="hidden min-w-0 truncate md:block" title={f.dateTime(last.at)}>
          {last.target === null ? null : (
            <span className="font-mono text-mono-sm">{last.target.ref.label} </span>
          )}
          <NewsWords news={last} />
        </span>
      )}
      <span className="ml-auto flex shrink-0 items-center gap-1">
        <Button size="sm" variant="ghost" onClick={onSee}>
          {t("awaySee")}
        </Button>
        <IconButton size="sm" icon={X} label={t("dismiss")} onClick={onDismiss} />
      </span>
    </div>
  )
}
