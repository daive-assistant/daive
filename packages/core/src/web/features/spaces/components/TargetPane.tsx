import { type SpaceView, type TargetRef, targetKey } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { EmptyState, IconButton } from "@daive/sdk/ui"
import {
  hrefOf,
  PluginBoundary,
  runMarkOf,
  StateMark,
  useTargetKindIcon,
  useTargetLooks,
} from "@daive/sdk/web"
import { ArrowUpRight, ExternalLink, Unlink } from "lucide-react"
import { ActionsMenu, NextStepButton } from "../../catalog/index.ts"
import { SpacesWebMessages } from "../messages.ts"
import { isLive } from "../model/board.ts"
import type { Place } from "../model/places.ts"
import { TargetWords, targetOf } from "./Board.tsx"
import { ClosePane, PaneBar } from "./Pane.tsx"

/**
 * One target in place: its next step and its actions, what runs on it, then what its plugin draws
 * of it (its merge request, its issue).
 */
export const TargetPane = ({
  target: ref,
  view,
  onOpen,
  onClose,
}: {
  readonly target: TargetRef
  readonly view: SpaceView
  readonly onOpen: (place: Place) => void
  readonly onClose: () => void
}) => {
  const t = useT(SpacesWebMessages)
  const Icon = useTargetKindIcon()(ref.kind)
  const look = useTargetLooks().get(ref.kind)
  const target = targetOf(view, targetKey(ref))?.target
  if (target === undefined) {
    return (
      <section className="flex h-full flex-col">
        <PaneBar icon={null} title={null}>
          <ClosePane onClose={onClose} />
        </PaneBar>
        <EmptyState icon={Unlink} title={t("target.left")} />
      </section>
    )
  }
  const runs = view.runs.filter(
    (run) =>
      isLive(run) &&
      [...Object.values(run.targets).flat(), ...run.produced].some(
        (one) => targetKey(one) === targetKey(ref),
      ),
  )
  const Detail = look?.value.detail
  return (
    <section aria-label={target.label} className="flex h-full min-w-0 flex-col">
      <PaneBar
        icon={<Icon aria-hidden className="size-4 shrink-0 text-tertiary" />}
        title={
          <h2 className="min-w-0 text-body font-medium text-primary" title={target.title}>
            <TargetWords target={target} />
          </h2>
        }
      >
        <NextStepButton target={target.ref} />
        <ActionsMenu targets={[target.ref]} />
        {target.href === null ? null : (
          <IconButton
            size="sm"
            icon={ArrowUpRight}
            label={t("openPage")}
            data-leaves
            href={hrefOf(target.href)}
          />
        )}
        {target.url === null ? null : (
          <IconButton
            size="sm"
            icon={ExternalLink}
            label={t("openOutside")}
            href={target.url}
            target="_blank"
          />
        )}
        <ClosePane onClose={onClose} />
      </PaneBar>
      {runs.length === 0 ? null : (
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-3">
          {runs.map((run) => (
            <button
              key={run.id}
              type="button"
              onClick={() => onOpen({ _tag: "Run", id: run.id })}
              className="flex h-7 max-w-64 min-w-0 items-center gap-1.5 rounded-md border border-default px-2 text-small text-secondary hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
            >
              <StateMark {...runMarkOf(run)} iconOnly />
              <span className="truncate">
                <TextView text={run.label} />
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="@container min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {look === undefined || Detail === undefined ? (
          <EmptyState icon={Icon as typeof Unlink} description={t("target.noDetail")} />
        ) : (
          <PluginBoundary plugin={look.plugin}>
            <Detail key={targetKey(ref)} target={target} />
          </PluginBoundary>
        )}
      </div>
    </section>
  )
}
