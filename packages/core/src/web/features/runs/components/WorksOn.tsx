import { type SessionTarget, type TargetSummary, targetKey } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { IconButton } from "@daive/sdk/ui"
import {
  hrefOf,
  PluginBoundary,
  type TargetDetailProps,
  useTargetKindIcon,
  useTargetLooks,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, ExternalLink, X } from "lucide-react"
import { type ComponentType, useMemo } from "react"
import { SessionsWebMessages } from "../../sessions/index.ts"
import { sessionTargetsAtom } from "../data/runs.ts"
import { targetSideIdOf } from "../model/runsModel.ts"

const NONE: ReadonlyArray<SessionTarget> = []

/**
 * What the session `session` works on (`WatchSessionTargets`): the targets its run was launched on
 * or produced, then those linked to them; none until read, or when it cannot be.
 */
export const useSessionTargets = (session: string): ReadonlyArray<SessionTarget> => {
  const result = useAtomValue(sessionTargetsAtom(session))
  return AsyncResult.isSuccess(result) ? result.value : NONE
}

/** A target the session works on that its plugin can draw beside the conversation. */
export interface TargetSide {
  /** `target:<kind>:<id>`: never a plugin's own side id. */
  readonly id: string
  readonly target: TargetSummary
  readonly plugin: string
  readonly detail: ComponentType<TargetDetailProps>
}

/** The sides of `worksOn`: one per target whose kind's look gives a `detail`. */
export const useTargetSides = (
  worksOn: ReadonlyArray<SessionTarget>,
): ReadonlyArray<TargetSide> => {
  const looks = useTargetLooks()
  return useMemo(
    () =>
      worksOn.flatMap(({ target }) => {
        const look = looks.get(target.ref.kind)
        const detail = look?.value.detail
        return look === undefined || detail === undefined
          ? []
          : [{ id: targetSideIdOf(target.ref), target, plugin: look.plugin, detail }]
      }),
    [worksOn, looks],
  )
}

const ITEM =
  "inline-flex h-7 max-w-80 min-w-0 items-center gap-1.5 rounded-md border px-2 text-small transition-colors duration-fast focus-visible:outline-2 focus-visible:outline-focus"

/**
 * What the session works on (its merge request, its issue), on one line of its header: each opens beside the
 * conversation when its plugin can draw it there, else leads to its page. A guessed one says so in
 * words, not by its dashed border alone. Nothing when it works on nothing Daive knows.
 */
export const WorksOn = ({
  worksOn,
  sides,
  open,
  onToggle,
}: {
  readonly worksOn: ReadonlyArray<SessionTarget>
  readonly sides: ReadonlyArray<TargetSide>
  /** The id of the side open now, or `null`. */
  readonly open: string | null
  readonly onToggle: (side: string) => void
}) => {
  const t = useT(SessionsWebMessages)
  const iconOf = useTargetKindIcon()
  if (worksOn.length === 0) return null
  return (
    <ul aria-label={t("worksOn")} className="flex min-w-0 items-center gap-1.5">
      {worksOn.map(({ target, certainty }) => {
        const Icon = iconOf(target.ref.kind)
        const side = sides.find((one) => one.id === targetSideIdOf(target.ref))
        const pressed = side !== undefined && open === side.id
        const inner = (
          <>
            <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            <span className="shrink-0 font-mono text-mono-sm">{target.label}</span>
            {target.title === target.label ? null : (
              <span className="min-w-0 truncate text-secondary">{target.title}</span>
            )}
            {certainty === "guessed" ? (
              <span className="shrink-0 text-tertiary italic">· {t("worksOnGuessed")}</span>
            ) : null}
          </>
        )
        const look = `${ITEM} ${
          pressed
            ? "border-working-line bg-selected text-accent"
            : "border-default bg-raised text-primary hover:border-strong"
        } ${certainty === "guessed" ? "border-dashed" : ""}`
        const title = certainty === "guessed" ? t("worksOnGuessedHint") : target.title
        const href = target.href === null ? target.url : hrefOf(target.href)
        return (
          <li key={targetKey(target.ref)} className="min-w-0">
            {side !== undefined ? (
              <button
                type="button"
                aria-pressed={pressed}
                aria-label={t(pressed ? "worksOnHide" : "worksOnShow", { label: target.label })}
                title={title}
                data-testid="session-works-on"
                className={look}
                onClick={() => onToggle(side.id)}
              >
                {inner}
              </button>
            ) : href !== null ? (
              <a
                href={href}
                aria-label={t("worksOnOpen", { label: target.label })}
                title={title}
                data-testid="session-works-on"
                className={look}
                {...(target.href === null ? { target: "_blank", rel: "noreferrer noopener" } : {})}
              >
                {inner}
              </a>
            ) : (
              <span title={title} data-testid="session-works-on" className={look}>
                {inner}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * A target beside the conversation: the core's bar (its icon, its reference and title, its page in
 * Daive and outside, Close), then its plugin's `detail` in its own boundary.
 */
export const TargetSidePane = ({
  side,
  onClose,
}: {
  readonly side: TargetSide
  readonly onClose: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const Icon = useTargetKindIcon()(side.target.ref.kind)
  const { target } = side
  return (
    <aside
      aria-label={target.label}
      data-testid="session-side"
      data-side={side.id}
      className="flex h-full min-w-0 flex-col border-l border-subtle bg-canvas outline-hidden"
    >
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-subtle pr-2 pl-4">
        <Icon aria-hidden className="size-4 shrink-0 text-tertiary" />
        <span className="shrink-0 font-mono text-mono-sm text-primary">{target.label}</span>
        <span className="min-w-0 flex-1 truncate text-small text-secondary" title={target.title}>
          {target.title}
        </span>
        {target.href === null ? null : (
          <IconButton
            size="sm"
            icon={ArrowUpRight}
            label={t("targetSideOpenPage")}
            href={hrefOf(target.href)}
          />
        )}
        {target.url === null ? null : (
          <IconButton
            size="sm"
            icon={ExternalLink}
            label={t("targetSideOpenOutside")}
            href={target.url}
            target="_blank"
          />
        )}
        <IconButton size="sm" icon={X} label={t("targetSideClose")} onClick={onClose} />
      </header>
      <div className="@container min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <PluginBoundary plugin={side.plugin}>
          <side.detail target={target} />
        </PluginBoundary>
      </div>
    </aside>
  )
}
