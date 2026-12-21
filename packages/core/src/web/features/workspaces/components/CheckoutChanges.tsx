import type { CheckoutDiff } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Card,
  Chip,
  Diff,
  EmptyState,
  IconButton,
  MiddleTruncate,
  parsePatch,
  SegmentedControl,
  SkeletonText,
  SplitPane,
} from "@daive/sdk/ui"
import { loadableOf } from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck, RefreshCw } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { checkoutDiffAtom, checkoutKey } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { codeLabelOf, codeToneOf, codeWordOf } from "../model/workspacesModel.ts"

type File = CheckoutDiff["files"][number]

const FileDiff = ({ file }: { readonly file: File }) => {
  const t = useT(WorkspacesWebMessages)
  const [mode, setMode] = useState<"unified" | "split">("unified")
  const hunks = useMemo(() => (file.patch === null ? [] : parsePatch(file.patch)), [file.patch])
  if (file.patch === null) {
    return (
      <div className="flex h-full flex-col gap-3 p-4">
        <span className="font-mono text-mono-sm text-primary">{file.path}</span>
        <p className="text-small text-secondary">
          {file.truncated ? t("patchCut") : t("binaryFile")}
        </p>
      </div>
    )
  }
  if (hunks.length === 0) {
    return (
      <div className="flex h-full flex-col gap-3 p-4">
        <span className="font-mono text-mono-sm text-primary">{file.path}</span>
        <p className="text-small text-secondary">{t("noLines")}</p>
      </div>
    )
  }
  return (
    <div className="h-full overflow-auto p-3">
      <Diff
        hunks={hunks}
        path={file.path}
        numbered
        mode={mode}
        wrap
        actions={
          <SegmentedControl
            size="sm"
            aria-label={t("diffMode")}
            value={mode}
            onChange={setMode}
            options={[
              { value: "unified", label: t("modeUnified") },
              { value: "split", label: t("modeSplit") },
            ]}
          />
        }
      />
    </div>
  )
}

/** As tall as the longest of the list and the chosen diff, between 240 and 640 px (or 70 % of the screen). */
const paneHeightOf = (diff: CheckoutDiff, file: File | undefined) => {
  const list = diff.files.length * 34 + 8
  // The diff's lines from its first hunk, as the Diff shows them, and its header.
  const patch = file?.patch ?? ""
  const lines = patch
    .slice(Math.max(0, patch.indexOf("@@")))
    .trimEnd()
    .split("\n").length
  const shown = Math.max(list, 24 + 36 + lines * 20)
  return `min(70vh, ${Math.min(640, Math.max(240, shown))}px)`
}

/** A file of a checkout's changes, as the list and the diff show it. */
export type ChangedFile = File

/**
 * The list of a checkout's changed files and the pane of the one chosen, kept by its path: a list
 * read again keeps it. `fileBadge` adds to a file's row (its notes), `renderDiff` draws the chosen
 * file (its plain diff by default), `header` comes above the panes. `selected` and `onSelect` let the
 * page choose the file (its keys); the panes keep it themselves otherwise.
 */
export const ChangesPanes = ({
  diff,
  fill,
  fileBadge,
  renderDiff,
  header,
  selected: chosen,
  onSelect,
}: {
  readonly diff: CheckoutDiff
  readonly fill: boolean
  readonly fileBadge?: ((path: string) => ReactNode) | undefined
  readonly renderDiff?: ((file: File) => ReactNode) | undefined
  readonly header?: ReactNode
  readonly selected?: string | null | undefined
  readonly onSelect?: ((path: string) => void) | undefined
}) => {
  const t = useT(WorkspacesWebMessages)
  const [own, setOwn] = useState<string | null>(null)
  const wanted = chosen === undefined ? own : chosen
  const file = diff.files.find((one) => one.path === wanted) ?? diff.files[0]
  const select = (path: string) => {
    setOwn(path)
    onSelect?.(path)
  }
  const height = paneHeightOf(diff, file)
  const panes = (
    <SplitPane
      id="workspaces.changes"
      panes={[
        {
          id: "files",
          label: t("changesFiles"),
          min: 180,
          max: 480,
          default: 260,
          children: (
            <ul
              aria-label={t("changesFiles")}
              className="flex h-full flex-col overflow-y-auto py-1"
            >
              {diff.files.map((one) => (
                <li key={one.path}>
                  <button
                    type="button"
                    aria-current={one === file ? "true" : undefined}
                    onClick={() => select(one.path)}
                    className="flex w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-hover aria-[current=true]:bg-selected focus-visible:bg-hover focus-visible:outline-hidden"
                  >
                    {/* What happened to it in a word; git's code on hover. */}
                    <span title={codeLabelOf({ path: one.path, code: one.status })}>
                      <Chip
                        tone={codeToneOf({ path: one.path, code: one.status })}
                        className="w-[4.75rem] shrink-0 justify-center"
                      >
                        {t(`change.${codeWordOf({ path: one.path, code: one.status })}`)}
                      </Chip>
                    </span>
                    <MiddleTruncate
                      text={one.path}
                      className="min-w-0 flex-1 font-mono text-mono-sm text-primary"
                    />
                    {fileBadge?.(one.path) ?? null}
                    {one.patch === null && !one.truncated ? null : (
                      <span className="shrink-0 font-mono text-caption text-tertiary tabular-nums">
                        {t("lineCounts", {
                          additions: one.additions,
                          deletions: one.deletions,
                        })}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ),
        },
        {
          id: "diff",
          min: 320,
          default: "fill",
          children:
            file === undefined ? null : renderDiff === undefined ? (
              <FileDiff key={file.path} file={file} />
            ) : (
              renderDiff(file)
            ),
        },
      ]}
    />
  )
  return (
    <div className={fill ? "flex h-full min-h-0 flex-col" : "flex flex-col gap-2"}>
      {diff.truncated && diff.files.length >= 300 ? (
        <Banner tone="info">{t("listCut")}</Banner>
      ) : null}
      {header ?? null}
      {fill ? (
        <div className="min-h-0 flex-1">{panes}</div>
      ) : (
        <Card padding="none" className="overflow-hidden" style={{ height }}>
          {panes}
        </Card>
      )}
    </div>
  )
}

const Changes = ({ diff, fill }: { readonly diff: CheckoutDiff; readonly fill: boolean }) => (
  <ChangesPanes diff={diff} fill={fill} />
)

/**
 * The changes of a checkout: its changed and untracked files against HEAD, and the
 * diff of the one chosen. A slot of the session's Changes tab, also on the worktree page.
 *
 * `fill`: it fills a frame of its own (the session's Changes tab) rather than being a card of a
 * page: no heading but a bar with the count and "Refresh", the panes as tall as the frame,
 * the empty state in its middle.
 */
export const CheckoutChanges = ({
  workspace,
  branch,
  fill = false,
}: {
  readonly workspace: string
  /** `null`: the workspace's own folder. */
  readonly branch: string | null
  readonly fill?: boolean | undefined
}) => {
  const t = useT(WorkspacesWebMessages)
  const atom = checkoutDiffAtom(checkoutKey(workspace, branch))
  const diff = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  if (fill) {
    const count = AsyncResult.isSuccess(diff) ? diff.value.files.length : null
    return (
      <section aria-label={t("changesTitle")} className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-subtle px-3 text-small text-secondary">
          <span className="min-w-0 flex-1 truncate">
            {count === null || count === 0 ? t("changesTitle") : t("changesCount", { count })}
          </span>
          <IconButton icon={RefreshCw} size="sm" label={t("changesRefresh")} onClick={refresh} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <AsyncContent
            state={loadableOf(diff)}
            skeleton={
              <div className="p-4">
                <SkeletonText lines={5} />
              </div>
            }
            errorTitle={t("changesFailed")}
            onRetry={refresh}
            isEmpty={(value) => value.files.length === 0}
            empty={
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState
                  icon={CircleCheck}
                  size="section"
                  framed={false}
                  title={t("changesEmpty")}
                />
              </div>
            }
          >
            {(value) => <Changes diff={value} fill />}
          </AsyncContent>
        </div>
      </section>
    )
  }
  return (
    <section aria-label={t("changesTitle")} className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-heading font-medium text-primary">{t("changesTitle")}</h2>
        <IconButton icon={RefreshCw} size="sm" label={t("changesRefresh")} onClick={refresh} />
      </div>
      <AsyncContent
        state={loadableOf(diff)}
        skeleton={<SkeletonText lines={5} />}
        errorTitle={t("changesFailed")}
        onRetry={refresh}
        isEmpty={(value) => value.files.length === 0}
        empty={<EmptyState icon={CircleCheck} size="inline" title={t("changesEmpty")} />}
      >
        {(value) => <Changes diff={value} fill={false} />}
      </AsyncContent>
    </section>
  )
}
