import { useT } from "@daive/sdk/i18n/react"
import { Avatar, EmptyState, RelativeTime, SegmentedControl } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import {
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleSlash,
  CornerDownRight,
  FileText,
  type LucideIcon,
  MessageSquare,
} from "lucide-react"
import { useState } from "react"
import { GitHubMessages } from "../../messages.ts"
import type { Discussion, DiscussionNote, NotePosition, ReviewState } from "../../shared/model.ts"
import {
  DISCUSSION_FILTERS,
  type DiscussionFilter,
  defaultDiscussionFilter,
  discussionCountsOf,
  discussionsShown,
  pathParts,
} from "../model/detail.ts"
import { MoreOnGitHub } from "./Parts.tsx"

/** Where a note sits: its file (folder muted) and line, or nothing on the whole pull request. */
export const PlaceOfNote = ({ position }: { readonly position: NotePosition | null }) => {
  const t = useT(GitHubMessages)
  if (position === null) return <span>{t("note.onPullRequest")}</span>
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

/** A note: its author's picture, name and handle, when, edited; then its text. */
export const Note = ({
  note,
  reply,
}: {
  readonly note: DiscussionNote
  readonly reply: boolean
}) => {
  const t = useT(GitHubMessages)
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
          {note.url === null ? null : (
            <a
              href={note.url}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={t("note.openOnGitHub")}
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

const VERDICTS: Readonly<
  Record<ReviewState, { readonly icon: LucideIcon; readonly className: string }>
> = {
  approved: { icon: CircleCheck, className: "text-success" },
  requested_changes: { icon: CircleAlert, className: "text-waiting" },
  commented: { icon: MessageSquare, className: "text-secondary" },
  dismissed: { icon: CircleSlash, className: "text-tertiary" },
  awaited: { icon: CircleDashed, className: "text-tertiary" },
}

/** What someone says of the pull request, or that it is awaited: an icon and its words. */
export const Verdict = ({ state }: { readonly state: ReviewState }) => {
  const t = useT(GitHubMessages)
  const look = VERDICTS[state]
  return (
    <span className={`inline-flex items-center gap-1 text-small ${look.className}`}>
      <look.icon aria-hidden className="size-3.5" />
      {t(`verdict.${state}`)}
    </span>
  )
}

/** A thread, a comment or a review, as a card: an unresolved thread in amber, a resolved one says by whom. */
export const DiscussionCard = ({ discussion }: { readonly discussion: Discussion }) => {
  const t = useT(GitHubMessages)
  const open = discussion.kind === "thread" && !discussion.resolved
  const head =
    discussion.kind === "thread" || discussion.verdict !== null ? (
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
          </span>
        )}
        {discussion.verdict === null ? null : <Verdict state={discussion.verdict} />}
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
        {discussion.notesCut ? (
          <p className="px-4 py-2 text-small text-tertiary">{t("note.moreReplies")}</p>
        ) : null}
      </div>
    </article>
  )
}

/**
 * The discussions of the overview: four filters with their counts, a card per thread, comment or
 * review. Read-only: answering and resolving happen on GitHub.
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
  const t = useT(GitHubMessages)
  const counts = discussionCountsOf(discussions)
  const [filter, setFilter] = useState<DiscussionFilter>(() => defaultDiscussionFilter(counts))
  const shown = discussionsShown(discussions, filter)
  return (
    <section className="flex flex-col gap-3" aria-labelledby="pr-discussions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="pr-discussions" className="flex items-baseline gap-2 text-heading text-primary">
          {t("page.discussions")}
          <span className="text-small font-normal text-tertiary">{counts.all}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<DiscussionFilter>
            aria-label={t("page.discussions")}
            value={filter}
            onChange={setFilter}
            // A zero is not said, only what there is.
            options={DISCUSSION_FILTERS.map((one) => ({
              value: one,
              label: t(`page.filter.${one}`),
              count: one === "all" || counts[one] === 0 ? undefined : counts[one],
            }))}
          />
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
      {cut ? <MoreOnGitHub text={t("page.discussionsCut")} url={url} /> : null}
    </section>
  )
}
