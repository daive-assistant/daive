import { type ChannelStatus, type DataSourceStatus, StoreMessages } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, StatusDot } from "@daive/sdk/ui"
import { askedEveryMs, channelLineOf, hrefOf, useNowUntil } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useEffect, useState } from "react"
import { reconnectChannelAtom } from "../data/sources.ts"
import { SyncWebMessages } from "../messages.ts"

/** The interval last known: a source being read says none for a moment, and the line would jump. */
const useLastKnown = (value: number | null): number | null => {
  const [known, setKnown] = useState(value)
  useEffect(() => {
    if (value !== null) setKnown(value)
  }, [value])
  return value ?? known
}

/**
 * The connection a plugin holds to its service (its channel): where it stands in a sentence, why
 * when it is not open, the way to its settings when they are what it lacks, and "Reconnect".
 */
export const ConnectionRow = ({
  channel,
  service,
  sources,
}: {
  readonly channel: ChannelStatus
  /** The name of its plugin. */
  readonly service: string
  /** The instances its plugin reads. */
  readonly sources: ReadonlyArray<DataSourceStatus>
}) => {
  const t = useT(SyncWebMessages)
  const text = useText()
  const now = useNowUntil(channel.state === "lost" ? channel.nextAt : null)
  const reconnect = useAtomSet(reconnectChannelAtom, { mode: "promiseExit" })
  const [failed, setFailed] = useState(false)
  const covered = sources.filter(({ source }) => channel.sources.includes(source))
  const asked = useLastKnown(askedEveryMs(covered))
  const line = channelLineOf(
    channel,
    { service, everyMs: covered.length === 0 ? null : asked },
    now,
  )
  const said = text(line.text)
  const why = channel.state === "lost" || channel.state === "refused" ? channel.message : null
  return (
    <li className="flex flex-wrap items-start gap-x-6 gap-y-2 px-4 py-4">
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
        <p className="text-body font-medium text-primary">
          <TextView text={channel.label} />
        </p>
        <p className="flex items-baseline gap-2 text-small text-secondary">
          <StatusDot
            tone={line.tone}
            pulse={channel.state === "connecting"}
            label={said}
            size={6}
            className="-translate-y-px"
          />
          <span aria-hidden className="tabular-nums">
            {said}
          </span>
        </p>
        {why === null ? null : (
          <p className="text-small text-secondary">
            <TextView text={why} />
          </p>
        )}
        {failed ? (
          <p role="alert" className="text-small text-danger">
            {t("reconnectFailed")}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {channel.state === "refused" || channel.state === "notSetUp" ? (
          <Button
            size="sm"
            variant="ghost"
            href={hrefOf(`/settings/plugins/${channel.owner}`)}
            aria-label={t("openSettingsLabel", { plugin: service })}
          >
            {t("openSettings")}
          </Button>
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          aria-label={t("reconnectLabel", { plugin: service })}
          onClick={async () => {
            setFailed(false)
            setFailed(Exit.isFailure(await reconnect({ payload: { id: channel.id } })))
          }}
        >
          {text(StoreMessages.text("channel.reconnect"))}
        </Button>
      </div>
    </li>
  )
}
