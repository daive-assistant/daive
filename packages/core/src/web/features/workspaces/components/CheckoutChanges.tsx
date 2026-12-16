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
import { useMemo, useState } from "react"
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

const Changes = ({ diff, fill }: { readonly diff: CheckoutDiff; readonly fill: boolean }) => {
  const t = useT(WorkspacesWebMessages)
  const [selected, setSelected] = useState(0)
  const file = diff.files[Math.min(selected, diff.files.length - 1)]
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
              {diff.files.map((one, index) => (
                <li key={one.path}>
                  <button
                    type="button"
                    aria-current={one === file ? "true" : undefined}
                    onClick={() => setSelected(index)}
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
          children: file === undefined ? null : <FileDiff key={file.path} file={file} />,
        },
      ]}
    />
  )
  return (
    <div className={fill ? "flex h-full min-h-0 flex-col" : "flex flex-col gap-2"}>
      {diff.truncated && diff.files.length >= 300 ? (
        <Banner tone="info">{t("listCut")}</Banner>
      ) : null}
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
