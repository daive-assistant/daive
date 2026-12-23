import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { CopyButton, EmptyState, ErrorState, RelativeTime, SkeletonRow } from "@daive/sdk/ui"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, GitCommitHorizontal } from "lucide-react"
import { GitHubMessages } from "../../messages.ts"
import { commitsAtom } from "../data/detail.ts"
import { commitsByDay, readFailureOf } from "../model/detail.ts"

const Loading = () => (
  <div className="flex flex-col gap-2">
    <SkeletonRow />
    <SkeletonRow />
    <SkeletonRow />
  </div>
)

/** The Commits tab: by day, each its title, author, time and short SHA to copy. */
export const CommitsTab = ({ reference }: { readonly reference: string }) => {
  const t = useT(GitHubMessages)
  const atom = commitsAtom(reference)
  const read = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  if (AsyncResult.isInitial(read)) return <Loading />
  if (AsyncResult.isFailure(read)) {
    return (
      <ErrorState
        size="section"
        title={t("commitsTab.failed")}
        message={<TextView text={readFailureOf(read.cause).message} />}
        onRetry={refresh}
      />
    )
  }
  const groups = commitsByDay(read.value.commits)
  if (groups.length === 0) {
    return <EmptyState size="section" icon={GitCommitHorizontal} title={t("commitsTab.none")} />
  }
  return (
    <div className="flex flex-col gap-6">
      {groups.map((group) => (
        <section key={group.day} className="flex flex-col gap-2">
          <h2 className="flex items-center gap-2 text-small font-medium text-secondary">
            <GitCommitHorizontal aria-hidden className="size-4 text-tertiary" />
            {group.day === "" ? t("commitsTab.undated") : <DayLabel day={group.day} />}
          </h2>
          <ul className="divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised">
            {group.commits.map((commit) => (
              <li key={commit.sha} className="flex items-center gap-3 px-4 py-2.5">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body text-primary">{commit.title}</span>
                  <span className="text-small text-tertiary">
                    {commit.authorName} · <RelativeTime at={Date.parse(commit.authoredAt)} />
                  </span>
                </div>
                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-sunken pl-1.5 font-mono text-mono-sm text-secondary ring-1 ring-subtle ring-inset">
                  {commit.shortId}
                  <CopyButton value={commit.sha} label={t("aside.copySha")} size="sm" />
                </span>
                {commit.url === null ? null : (
                  <a
                    href={commit.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    aria-label={t("commitsTab.open", { sha: commit.shortId })}
                    className="shrink-0 rounded p-1 text-tertiary hover:text-accent"
                  >
                    <ArrowUpRight aria-hidden className="size-3.5" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {read.value.more === 0 ? null : (
        <p className="text-small text-tertiary">
          {t("commitsTab.more", { count: read.value.more })}
        </p>
      )}
    </div>
  )
}

/** A day, `YYYY-MM-DD`, in the reader's words. */
const DayLabel = ({ day }: { readonly day: string }) => {
  const f = useFormatters()
  const [y, m, d] = day.split("-").map(Number)
  return <>{f.date(new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime(), Date.now())}</>
}
