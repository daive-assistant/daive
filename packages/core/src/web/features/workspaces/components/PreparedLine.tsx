import type { Worktree } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { CopyButton, Disclosure } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import {
  ArrowUpRight,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleDotDashed,
  TriangleAlert,
} from "lucide-react"
import type { ReactNode } from "react"
import { WorkspacesWebMessages } from "../messages.ts"
import { preparedStateOf } from "../model/workspacesModel.ts"

/** The link to the run whose log says what Daive did, over the line's own link. */
const RunLink = ({ run }: { readonly run: string }) => {
  const t = useT(WorkspacesWebMessages)
  return (
    <a
      href={hrefOf(`/runs/${run}`)}
      className="relative z-[1] text-secondary underline-offset-2 hover:underline focus-visible:underline"
    >
      {t("openRun")}
    </a>
  )
}

/** What the setup did, in `Details`: its command, to copy, and how it ended. */
const SetupDetails = ({
  setup,
}: {
  readonly setup: NonNullable<Worktree["prepared"]>["setup"]
}) => {
  const t = useT(WorkspacesWebMessages)
  if (setup === null) return null
  const outcome = (() => {
    switch (setup.state) {
      case "done":
        return t("setupDone", { ms: setup.durationMs ?? 0 })
      case "running":
        return t("setupRunning")
      case "failed":
        return setup.exitCode !== null ? (
          t("setupExited", { code: setup.exitCode })
        ) : (
          <>
            {t("setupStopped")} {setup.why === null ? null : <TextView text={setup.why} />}
          </>
        )
      case "notRun":
        return (
          <>
            {t("setupNotRun")} {setup.why === null ? null : <TextView text={setup.why} />}
          </>
        )
    }
  })()
  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption text-tertiary">{t("setupLabel")}</span>
      <span className="flex min-w-0 items-center gap-1">
        <span className="truncate font-mono text-mono-sm text-primary" title={setup.command}>
          {setup.command}
        </span>
        <CopyButton value={setup.command} label={t("setupCopy")} size="sm" />
      </span>
      <span
        className={`text-small ${setup.state === "failed" ? "text-warning" : "text-secondary"}`}
      >
        {outcome}
      </span>
    </div>
  )
}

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

/** Each port something answers on, as a link that opens it. */
const AnsweringPorts = ({
  worktree,
  name,
}: {
  readonly worktree: Worktree
  readonly name: string
}) => {
  const t = useT(WorkspacesWebMessages)
  return worktree.answering.length === 0 ? null : (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-small">
      {worktree.answering.map((port) => (
        <a
          key={port}
          href={`http://localhost:${port}`}
          target="_blank"
          rel="noreferrer"
          aria-label={t("portOpen", { port, name })}
          className="relative z-[1] inline-flex items-center gap-1 text-success underline-offset-2 hover:underline focus-visible:underline"
        >
          <CircleDot aria-hidden className="size-3" />
          {t("portAnswers", { port })}
          <ArrowUpRight aria-hidden className="size-3" />
        </a>
      ))}
    </span>
  )
}

/**
 * What Daive did to a worktree it made, on its line: preparing (with its run), ready and how long
 * it took, what was left out, a setup that failed (with its run), interrupted; and in `Details`,
 * each path copied, cloned or left out with its reason, and the setup with its command to copy. Nothing for a worktree Daive did not prepare. Each state has its icon and its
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
            {state.run === null ? null : <RunLink run={state.run} />}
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
        return state.leftOut === 0 && !state.heldBack && state.setupFailed === null ? (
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
            {state.setupFailed === null ? null : (
              <span>
                ·{" "}
                {state.setupFailed.exitCode !== null ? (
                  t("setupFailed", { code: state.setupFailed.exitCode })
                ) : (
                  <>
                    {t("setupFailedWhy")}{" "}
                    {state.setupFailed.why === null ? null : (
                      <TextView text={state.setupFailed.why} />
                    )}
                  </>
                )}
              </span>
            )}
            {(state.setupFailed?.run ?? null) === null ? null : (
              <RunLink run={state.setupFailed?.run ?? ""} />
            )}
            {state.heldBack ? <span className="text-secondary">· {t("heldBack")}</span> : null}
          </span>
        )
    }
  })()
  const ports = prepared.ports
  const hasDetails =
    prepared.copied.length + prepared.cloned.length + prepared.skipped.length > 0 ||
    prepared.staleLockfile !== null ||
    prepared.setup !== null ||
    ports !== null
  const silent =
    ports === null
      ? []
      : Array.from({ length: ports.count }, (_, index) => ports.first + index).filter(
          (port) => !worktree.answering.includes(port),
        )
  return (
    <div className="relative z-[1] flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {head}
        <AnsweringPorts worktree={worktree} name={name} />
      </div>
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
            {ports === null ? null : (
              <div className="flex flex-col gap-1">
                <span className="text-caption text-tertiary">{t("portsLabel")}</span>
                <span className="font-mono text-mono-sm text-primary">
                  {t("portsRange", { first: ports.first, last: ports.first + ports.count - 1 })}
                </span>
                {silent.length === 0 || silent.length === ports.count ? null : (
                  <span className="text-small text-secondary">
                    {silent.map((port) => t("portSilent", { port })).join(" · ")}
                  </span>
                )}
              </div>
            )}
            <SetupDetails setup={prepared.setup} />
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
