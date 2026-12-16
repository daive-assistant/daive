import { useT } from "@daive/sdk/i18n/react"
import { Avatar, EmptyState, RelativeTime, SegmentedControl } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import {
  Activity,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  CornerDownRight,
  FileText,
  Lock,
  MessageSquare,
} from "lucide-react"
import { useState } from "react"
import { GitLabMessages } from "../../messages.ts"
import type { Discussion, DiscussionNote, NotePosition } from "../../shared/model.ts"
import {
  DISCUSSION_FILTERS,
  type DiscussionFilter,
  defaultDiscussionFilter,
  discussionCountsOf,
  discussionsShown,
  pathParts,
} from "../model/detail.ts"

/** Where a note sits: its file (folder muted) and line, or nothing on the whole merge request. */
export const PlaceOfNote = ({ position }: { readonly position: NotePosition | null }) => {
  const t = useT(GitLabMessages)
  if (position === null) return <span>{t("note.onMergeRequest")}</span>
  const { dir, file } = pathParts(position.path)
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <FileText aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      <span className="truncate font-mono text-mono-sm">
        <span className="text-tertiary">{dir}</span>
        <span className="text-primary">{file}</span>
      </span>
      {position.line === null ? null : (
        <span className="shrink-0 text-tertiary">
          {position.removed
            ? t("note.lineRemoved", { line: position.line })
            : t("note.line", { line: position.line })}
        </span>
      )}
    </span>
  )
}

/** A note: its author's picture, name and handle, when, edited, internal; then its text. */
const Note = ({ note, reply }: { readonly note: DiscussionNote; readonly reply: boolean }) => {
  const t = useT(GitLabMessages)
  const name = note.author?.name ?? t("note.unknown")
  return (
    <div className="group/note flex gap-3 px-4 py-3">
      <Avatar
        name={name}
        src={note.author?.avatarUrl ?? undefined}
        size="md"
        labelled={false}
        className="mt-0.5"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-small">
          {reply ? <CornerDownRight aria-hidden className="size-3.5 text-tertiary" /> : null}
          <span className="font-medium text-primary">{name}</span>
          {note.author === null ? null : (
            <span className="text-tertiary">@{note.author.username}</span>
          )}
          <span aria-hidden className="text-disabled">
            ·
          </span>
          <span className="text-tertiary">
            <RelativeTime at={Date.parse(note.createdAt)} />
          </span>
          {note.editedAt === null ? null : (
            <span className="text-tertiary italic">{t("note.edited")}</span>
          )}
          {note.internal ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-waiting-soft px-1.5 text-caption font-medium text-waiting ring-1 ring-waiting-line ring-inset">
              <Lock aria-hidden className="size-3" />
              {t("note.internal")}
            </span>
          ) : null}
          {note.url === null ? null : (
            <a
              href={note.url}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={t("note.openOnGitLab")}
              className="ml-auto rounded p-0.5 text-tertiary opacity-0 group-hover/note:opacity-100 focus-visible:opacity-100 hover:text-accent"
            >
              <ArrowUpRight aria-hidden className="size-3.5" />
            </a>
          )}
        </div>
        <div className="text-body text-primary">
          <Markdown source={note.body} variant="compact" />
        </div>
        {note.cut ? <p className="text-small text-tertiary">{t("note.cut")}</p> : null}
      </div>
    </div>
  )
}

/** A line of GitLab's own activity ("added the label backend"), muted. */
const ActivityLine = ({ discussion }: { readonly discussion: Discussion }) => {
  const t = useT(GitLabMessages)
  const note = discussion.notes[0]
  if (note === undefined) return null
  return (
    <div className="flex items-center gap-2 px-1 text-small text-secondary">
      <Activity aria-hidden className="size-3.5 shrink-0 text-tertiary" />
      <span className="font-medium text-primary">{note.author?.name ?? t("note.unknown")}</span>
      <span className="min-w-0 truncate">{note.body}</span>
      <span className="shrink-0 text-tertiary">
        <RelativeTime at={Date.parse(note.createdAt)} />
      </span>
    </div>
  )
}

/** A thread or a comment, as a card: an unresolved thread in amber, a resolved one says by whom. */
export const DiscussionCard = ({ discussion }: { readonly discussion: Discussion }) => {
  const t = useT(GitLabMessages)
  if (discussion.kind === "activity") return <ActivityLine discussion={discussion} />
  const open = discussion.kind === "thread" && !discussion.resolved
  const head =
    discussion.kind === "thread" || discussion.position !== null ? (
      <div
        className={`flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-1.5 text-small ${
          open ? "border-waiting-line bg-waiting-soft/50" : "border-subtle bg-sunken/60"
        }`}
      >
        {discussion.kind !== "thread" ? null : open ? (
          <span className="inline-flex items-center gap-1 font-medium text-waiting">
            <CircleAlert aria-hidden className="size-3.5" />
            {t("note.unresolved")}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-success">
            <CircleCheck aria-hidden className="size-3.5" />
            {discussion.resolvedBy === null
              ? t("note.resolved")
              : t("note.resolvedBy", { name: discussion.resolvedBy.name })}
            {discussion.resolvedAt === null ? null : (
              <span className="text-tertiary">
                <RelativeTime at={Date.parse(discussion.resolvedAt)} />
              </span>
            )}
          </span>
        )}
        {discussion.position === null ? null : <PlaceOfNote position={discussion.position} />}
        {discussion.outdated ? (
          <span className="text-tertiary italic">{t("note.outdated")}</span>
        ) : null}
      </div>
    ) : null
  return (
    <article
      className={`overflow-hidden rounded-xl border bg-raised ${
        open ? "border-waiting-line" : "border-default"
      }`}
    >
      {head}
      <div className="divide-y divide-subtle">
        {discussion.notes.map((note, index) => (
          <Note key={note.id} note={note} reply={index > 0} />
        ))}
      </div>
    </article>
  )
}

/**
 * The discussions of the overview: four filters with their counts, GitLab's activity on demand,
 * a card per thread or comment. Read-only: answering and resolving happen on GitLab.
 */
export const Discussions = ({
  discussions,
  cut,
  url,
}: {
  readonly discussions: ReadonlyArray<Discussion>
  readonly cut: boolean
  readonly url: string
}) => {
  const t = useT(GitLabMessages)
  const counts = discussionCountsOf(discussions)
  const [filter, setFilter] = useState<DiscussionFilter>(() => defaultDiscussionFilter(counts))
  const [activity, setActivity] = useState(false)
  const shown = discussionsShown(discussions, filter, activity)
  return (
    <section className="flex flex-col gap-3" aria-labelledby="mr-discussions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="mr-discussions" className="flex items-baseline gap-2 text-heading text-primary">
          {t("page.discussions")}
          <span className="text-small font-normal text-tertiary">{counts.all}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<DiscussionFilter>
            aria-label={t("page.discussions")}
            value={filter}
            onChange={setFilter}
            // The size of the activity switch beside it; a zero is not said, only what there is.
            options={DISCUSSION_FILTERS.map((one) => ({
              value: one,
              label: t(`page.filter.${one}`),
              count: one === "all" || counts[one] === 0 ? undefined : counts[one],
            }))}
          />
          {counts.activity === 0 ? null : (
            <button
              type="button"
              aria-pressed={activity}
              onClick={() => {
                setActivity(!activity)
                if (!activity) setFilter("all")
              }}
              className={`inline-flex h-control-md items-center gap-1.5 rounded-lg px-3 text-body ring-1 ring-inset focus-visible:outline-2 focus-visible:outline-focus ${
                activity
                  ? "bg-working-soft text-working ring-working-line"
                  : "text-secondary ring-default hover:bg-hover"
              }`}
            >
              <Activity aria-hidden className="size-3.5" />
              {t("page.filter.activity")}
              <span className="text-tertiary">{counts.activity}</span>
            </button>
          )}
        </div>
      </div>
      {shown.length === 0 ? (
        <EmptyState
          size="inline"
          icon={MessageSquare}
          title={discussions.length === 0 ? t("page.noDiscussions") : t("page.noThreads")}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {shown.map((discussion) => (
            <DiscussionCard key={discussion.id} discussion={discussion} />
          ))}
        </div>
      )}
      {cut ? (
        <p className="text-small text-secondary">
          {t("page.discussionsCut")}{" "}
          <a href={url} target="_blank" rel="noreferrer noopener" className="text-accent underline">
            {t("page.openOnGitLab")}
          </a>
        </p>
      ) : null}
    </section>
  )
}
