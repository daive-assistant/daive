import { useT } from "@daive/sdk/i18n/react"
import { Button, SkeletonText } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { X } from "lucide-react"
import { CatalogWebMessages, MyLaunchCard } from "../../../catalog/index.ts"
import { RunCard, sessionRunsAtom } from "../../../runs/index.ts"
import type { MyLaunch as Launch } from "../../model/runMentionModel.ts"

/**
 * What I launch from the composer of `session` (`@run-`), above it: my card, then, once it
 * launched, the run it made, live, until I close it (`Escape`, or `Close`). The focus goes back
 * to the composer as it closes (`onClose`).
 */
export const MyLaunch = ({
  session,
  launch,
  onLaunched,
  onClose,
}: {
  readonly session: string
  readonly launch: Launch
  readonly onLaunched: (runs: ReadonlyArray<string>) => void
  readonly onClose: () => void
}) =>
  launch.launched === null ? (
    <MyLaunchCard
      session={session}
      subject={launch.subject}
      targets={launch.targets}
      onLaunched={onLaunched}
      onClose={onClose}
    />
  ) : (
    <Launched session={session} ids={launch.launched} onClose={onClose} />
  )

const Launched = ({
  session,
  ids,
  onClose,
}: {
  readonly session: string
  readonly ids: ReadonlyArray<string>
  readonly onClose: () => void
}) => {
  const t = useT(CatalogWebMessages)
  const result = useAtomValue(sessionRunsAtom(session))
  const runs = AsyncResult.isSuccess(result)
    ? result.value.filter((run) => ids.includes(run.id))
    : []
  const [first] = runs
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape closes it, as the card did.
    <div
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      {first === undefined ? (
        <span role="status" aria-label={t("draft.launching")}>
          <SkeletonText lines={1} />
        </span>
      ) : (
        <RunCard runs={runs} label={first.label} />
      )}
      <Button
        size="sm"
        variant="ghost"
        icon={X}
        className="absolute top-2 right-2"
        onClick={onClose}
      >
        {t("draft.close")}
      </Button>
    </div>
  )
}
