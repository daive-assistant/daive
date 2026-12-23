import type { Text } from "@daive/sdk/contracts"
import { isTextKey } from "@daive/sdk/i18n"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button } from "@daive/sdk/ui"
import { askedEveryMs, channelLineOf, hrefOf, pluginRoute, useNowUntil } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Unplug } from "lucide-react"
import type { ReactNode } from "react"
import { SlackMessages } from "../../messages.ts"
import { SlackPlugin, type SlackState } from "../../shared/index.ts"
import { socketAtom, syncAtom } from "../data/slack.ts"
import { isBlocking, type Obstacle } from "../model/tokens.ts"
import { ObstacleBanner } from "./ObstacleBanner.tsx"

export const CONNECT_HREF = hrefOf(pluginRoute(SlackPlugin.id, "/connect"))

/** Slack refused something for a scope the app lacks: the manifest that has it is the way out. */
export const isScope = (text: Text): boolean => {
  const scope = SlackMessages.text("scope.missing", { scope: "" })
  return isTextKey(text) && isTextKey(scope) && text.key === scope.key
}

/**
 * What keeps Slack from being heard now, one thing at a time, what stops the most first; nothing
 * when all goes well.
 */
export const Trouble = ({
  slack,
  obstacle,
  onShowManifest,
}: {
  readonly slack: SlackState
  readonly obstacle: Obstacle | null
  /** On the page that connects Slack itself, which the ways out then do not lead to. */
  readonly onShowManifest?: () => void
}): ReactNode => {
  const t = useT(SlackMessages)
  const statuses = useAtomValue(syncAtom)
  const socket = useAtomValue(socketAtom)
  const now = useNowUntil(socket?.nextAt ?? null)
  const inTheWay =
    obstacle === null ? null : (
      <ObstacleBanner
        obstacle={obstacle}
        url={slack.url}
        manifest={
          onShowManifest === undefined
            ? { href: `${CONNECT_HREF}?manifest` }
            : { onClick: onShowManifest }
        }
      />
    )
  if (obstacle !== null && isBlocking(obstacle)) return inTheWay
  const connection =
    onShowManifest !== undefined ? undefined : (
      <Button size="sm" href={CONNECT_HREF}>
        {t("feed.connection")}
      </Button>
    )
  const failing = statuses.find((one) => one.state === "failing" && one.message !== null)
  if (failing?.message != null) {
    if (obstacle?._tag === "ScopeMissing" && isScope(failing.message)) return inTheWay
    return (
      <Banner tone="danger" icon={Unplug} actions={connection}>
        <TextView text={failing.message} />
      </Banner>
    )
  }
  // Not accepted yet, it is why the live connection is refused.
  if (obstacle?._tag === "NotAccepted") return inTheWay
  if (socket === null || !["shared", "lost", "refused", "limited"].includes(socket.state)) {
    return inTheWay
  }
  const line = channelLineOf(socket, { service: "Slack", everyMs: askedEveryMs(statuses) }, now)
  return (
    <Banner tone={line.tone} actions={socket.state === "refused" ? connection : undefined}>
      <TextView text={line.text} />
      {socket.message === null ? null : (
        <p className="text-small">
          <TextView text={socket.message} />
        </p>
      )}
    </Banner>
  )
}
