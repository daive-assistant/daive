import type { Worktree } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Disclosure } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { CircleCheck, CircleDashed, CircleDotDashed, TriangleAlert } from "lucide-react"
import type { ReactNode } from "react"
import { WorkspacesWebMessages } from "../messages.ts"
import { preparedStateOf } from "../model/workspacesModel.ts"

const PathList = ({
  label,
  paths,
}: {
  readonly label: string
  readonly paths: ReadonlyArray<{ readonly path: string; readonly why?: ReactNode }>
}) =>
  paths.length === 0 ? null : (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-tertiary">{label}</span>
      <ul className="flex flex-col gap-0.5">
        {paths.map((item) => (
          <li key={item.path} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="font-mono text-mono-sm text-primary">{item.path}</span>
            {item.why === undefined ? null : (
              <span className="text-small text-secondary">{item.why}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )

/**
 * What Daive did to a worktree it made, on its line: preparing (with its run), ready and how long
 * it took, what was left out, interrupted; and in `Details`, each path copied, cloned or left out
 * with its reason. Nothing for a worktree Daive did not prepare. Each state has its icon and its
 * words, never a colour alone.
 */
export const PreparedLine = ({
  worktree,
  name,
}: {
  readonly worktree: Worktree
  /** What names the worktree, for the details' label. */
  readonly name: string
}) => {
  const t = useT(WorkspacesWebMessages)
  const state = preparedStateOf(worktree.prepared)
  const prepared = worktree.prepared
  if (state === null || prepared === null) return null
  const head = (() => {
    switch (state._tag) {
      case "preparing":
        return (
          <span className="inline-flex items-center gap-1.5 text-small text-working">
            <CircleDotDashed aria-hidden className="size-3.5 shrink-0" />
            {t("preparing")}
            {state.run === null ? null : (
              <a
                href={hrefOf(`/runs/${state.run}`)}
                className="relative z-[1] text-secondary underline-offset-2 hover:underline focus-visible:underline"
              >
                {t("openRun")}
              </a>
            )}
          </span>
        )
      case "interrupted":
        return (
          <span className="inline-flex items-center gap-1.5 text-small text-warning">
            <CircleDashed aria-hidden className="size-3.5 shrink-0" />
            {t("preparedInterrupted")}
          </span>
        )
      case "ready":
        return state.leftOut === 0 && !state.heldBack ? (
          <span className="inline-flex items-center gap-1.5 text-small text-success">
            <CircleCheck aria-hidden className="size-3.5 shrink-0" />
            {t("readyIn", { ms: state.ms })}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-small text-warning">
            <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
            {state.leftOut === 0
              ? t("readyIn", { ms: state.ms })
              : t("readyLeftOut", { ms: state.ms, count: state.leftOut })}
            {state.heldBack ? <span className="text-secondary">· {t("heldBack")}</span> : null}
          </span>
        )
    }
  })()
  const hasDetails =
    prepared.copied.length + prepared.cloned.length + prepared.skipped.length > 0 ||
    prepared.staleLockfile !== null
  return (
    <div className="relative z-[1] flex flex-col gap-1">
      {head}
      {!hasDetails ? null : (
        <Disclosure
          title={t("preparedDetails")}
          meta={<span className="sr-only">{t("preparedDetailsOf", { name })}</span>}
        >
          <div className="flex flex-col gap-2 pt-1">
            <PathList
              label={t("copiedLabel")}
              paths={prepared.copied.map((copy) => ({ path: copy.path }))}
            />
            <PathList label={t("clonedLabel")} paths={prepared.cloned.map((path) => ({ path }))} />
            <PathList
              label={t("leftOutLabel")}
              paths={prepared.skipped.map((skip) => ({
                path: skip.path,
                why: <TextView text={skip.why} />,
              }))}
            />
            {prepared.more === 0 ? null : (
              <span className="text-small text-tertiary">
                {t("morePaths", { count: prepared.more })}
              </span>
            )}
            {prepared.staleLockfile === null ? null : (
              <span className="text-small text-warning">
                {t("staleLockfile", { file: prepared.staleLockfile })}
              </span>
            )}
          </div>
        </Disclosure>
      )}
    </div>
  )
}
