import type { TargetRef, WorkspaceChoice } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { Avatar, AvatarStack, CopyButton, ProgressBar, RelativeTime } from "@daive/sdk/ui"
import { hrefOf, TargetLinks, WhatRanHere, workspacesAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  BadgeCheck,
  Check,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock,
  FolderGit2,
  type LucideIcon,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react"
import type { ReactNode } from "react"
import { GitLabMessages } from "../../messages.ts"
import type {
  ApprovalRule,
  Discussion,
  MergeRequest,
  MergeRequestFacts,
  Person,
  ReviewState,
} from "../../shared/model.ts"
import { discussionCountsOf, reviewersInOrder } from "../model/detail.ts"

/** An aside's part: its title, a count in grey, then its body. */
const Part = ({
  title,
  count,
  children,
}: {
  readonly title: string
  readonly count?: number | undefined
  readonly children: ReactNode
}) => (
  <section className="flex flex-col gap-2.5">
    <h2 className="flex items-baseline gap-2 text-body font-semibold text-primary">
      {title}
      {count === undefined ? null : (
        <span className="text-small font-normal text-tertiary">{count}</span>
      )}
    </h2>
    {children}
  </section>
)

const REVIEW_LOOKS: Readonly<
  Record<ReviewState, { readonly icon: LucideIcon; readonly className: string } | null>
> = {
  approved: { icon: CircleCheck, className: "text-success" },
  requested_changes: { icon: CircleAlert, className: "text-waiting" },
  review_started: { icon: Clock, className: "text-info" },
  reviewed: { icon: Check, className: "text-secondary" },
  unapproved: { icon: CircleDashed, className: "text-tertiary" },
  unreviewed: null,
}

const PersonLine = ({ person, end }: { readonly person: Person; readonly end?: ReactNode }) => (
  <li className="flex min-w-0 items-center gap-2 text-body">
    <Avatar name={person.name} src={person.avatarUrl ?? undefined} size="md" labelled={false} />
    <span className="min-w-0 flex-1 truncate text-primary">{person.name}</span>
    {end}
  </li>
)

/** The reviewers and their verdicts, who holds it back first. */
const Reviewers = ({ mergeRequest }: { readonly mergeRequest: MergeRequest }) => {
  const t = useT(GitLabMessages)
  const reviewers = reviewersInOrder(mergeRequest.extras.reviewers)
  return (
    <Part title={t("aside.reviewers")} count={reviewers.length}>
      {reviewers.length === 0 ? (
        <p className="text-small text-tertiary">{t("aside.noReviewers")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {reviewers.map((reviewer) => {
            const look = REVIEW_LOOKS[reviewer.state]
            return (
              <PersonLine
                key={reviewer.username}
                person={reviewer}
                end={
                  look === null ? (
                    <span className="text-small text-tertiary">{t("review.unreviewed")}</span>
                  ) : (
                    <span className={`inline-flex items-center gap-1 text-small ${look.className}`}>
                      <look.icon aria-hidden className="size-3.5" />
                      {t(`review.${reviewer.state}`)}
                    </span>
                  )
                }
              />
            )
          })}
        </ul>
      )}
    </Part>
  )
}

/**
 * A rule of approval, as a card: its name, how many of how many in its tone, who approved and,
 * while it waits, who may approve.
 */
const RuleCard = ({ rule }: { readonly rule: ApprovalRule }) => {
  const t = useT(GitLabMessages)
  const met = rule.approved
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-default bg-raised px-3 py-2">
      <span className="flex items-center gap-2 text-body">
        {met ? (
          <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success-dot" />
        ) : (
          <CircleDashed aria-hidden className="size-3.5 shrink-0 text-waiting-dot" />
        )}
        <span className="min-w-0 flex-1 truncate font-medium text-primary">{rule.name}</span>
        <span className={`text-small tabular-nums ${met ? "text-success" : "text-waiting"}`}>
          {t("aside.ruleCount", { approved: rule.approvedBy.length, required: rule.required })}
        </span>
      </span>
      {rule.approvedBy.length > 0 ? (
        <span className="flex items-center gap-2 text-small text-secondary">
          {t("aside.approvedByPeople")}
          <AvatarStack
            size="sm"
            people={rule.approvedBy.map((one) => ({
              name: one.name,
              src: one.avatarUrl ?? undefined,
              mark: "approved" as const,
            }))}
          />
        </span>
      ) : rule.eligible.length > 0 ? (
        <span className="flex min-w-0 items-center gap-2 text-small text-secondary">
          <span className="shrink-0">{t("aside.ruleEligible")}</span>
          <AvatarStack
            size="sm"
            people={rule.eligible.map((one) => ({
              name: one.name,
              src: one.avatarUrl ?? undefined,
            }))}
          />
          <span className="min-w-0 truncate">
            {rule.eligible.map((one) => one.name).join(", ")}
          </span>
        </span>
      ) : null}
    </li>
  )
}

/** How many approvals it has, and how many it still needs, as a bar; who approved, by rule. */
const Approvals = ({
  mergeRequest,
  facts,
}: {
  readonly mergeRequest: MergeRequest
  readonly facts: MergeRequestFacts
}) => {
  const t = useT(GitLabMessages)
  const given = facts.approvedBy.length
  const required = Math.max(mergeRequest.approvalsRequired, given + facts.approvalsLeft)
  const missing = mergeRequest.approved ? 0 : Math.max(1, facts.approvalsLeft)
  // GitLab's one rule "anyone may approve" says no more than the bar: cards only for real rules.
  const rules =
    facts.approvalRules.length === 1 && facts.approvalRules[0]?.eligible.length === 0
      ? []
      : facts.approvalRules
  return (
    <Part title={t("aside.approvals")}>
      {mergeRequest.approved ? (
        <p className="inline-flex items-center gap-1.5 text-body text-success">
          <BadgeCheck aria-hidden className="size-4" />
          {required === 0
            ? t("aside.approvedNoRule")
            : t("aside.approvedBy", { count: given, required })}
        </p>
      ) : (
        <p className="inline-flex items-center gap-1.5 text-body text-waiting">
          <CircleDashed aria-hidden className="size-4" />
          {t("aside.approvalsMissing", { count: missing, required: Math.max(required, missing) })}
        </p>
      )}
      {required === 0 ? null : (
        <ProgressBar
          value={given}
          max={required}
          tone="waiting"
          label={t("aside.approvedBy", { count: given, required })}
        />
      )}
      {rules.length === 0 ? null : (
        <ul className="flex flex-col gap-2">
          {rules.map((rule) => (
            <RuleCard key={rule.name} rule={rule} />
          ))}
        </ul>
      )}
      {given === 0 || rules.length > 0 ? null : (
        <div className="flex items-center gap-2 text-small text-secondary">
          {t("aside.approvedByPeople")}
          <AvatarStack
            size="sm"
            people={facts.approvedBy.map((one) => ({
              name: one.name,
              src: one.avatarUrl ?? undefined,
              mark: "approved" as const,
            }))}
          />
        </div>
      )}
    </Part>
  )
}

const Assignees = ({ people }: { readonly people: ReadonlyArray<Person> }) => {
  const t = useT(GitLabMessages)
  return (
    <Part title={t("aside.assignees")} count={people.length}>
      {people.length === 0 ? (
        <p className="text-small text-tertiary">{t("aside.noAssignees")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {people.map((one) => (
            <PersonLine key={one.username} person={one} />
          ))}
        </ul>
      )}
    </Part>
  )
}

/** The workspaces of mine its project is in, each a link to its page; why none when none is. */
const Workspace = ({ choice }: { readonly choice: WorkspaceChoice }) => {
  const t = useT(GitLabMessages)
  const workspaces = useAtomValue(workspacesAtom)
  const nameOf = (id: string) =>
    (AsyncResult.isSuccess(workspaces)
      ? workspaces.value.find((one) => one.id === id)?.name
      : undefined) ?? id
  const ids =
    choice._tag === "Found" ? [choice.workspace] : choice._tag === "Pick" ? choice.options : []
  return (
    <Part title={t("aside.workspace")}>
      {choice._tag === "Nowhere" ? (
        <p className="text-small text-tertiary">
          <TextView text={choice.reason} />
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {ids.map((id) => (
            <li key={id}>
              <a
                href={hrefOf(`/workspaces/${encodeURIComponent(id)}`)}
                className="inline-flex min-w-0 items-center gap-2 text-body text-primary hover:text-accent hover:underline"
              >
                <FolderGit2 aria-hidden className="size-4 shrink-0 text-tertiary" />
                <span className="truncate">{nameOf(id)}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Part>
  )
}

/**
 * "Linked to": the targets tied to it (the worktree a run made for it, an issue it closes), its
 * workspaces aside, which have their own part; hidden while it has none.
 */
const Links = ({ target }: { readonly target: TargetRef }) => {
  const t = useT(GitLabMessages)
  return (
    <section className="hidden flex-col gap-2.5 has-[li]:flex">
      <h2 className="text-body font-semibold text-primary">{t("aside.links")}</h2>
      <TargetLinks target={target} exceptKinds={["workspace"]} />
    </section>
  )
}

/** A milestone's due date in days, "due in 3 days", the date in its tooltip. */
const DueDate = ({ at }: { readonly at: number }) => {
  const t = useT(GitLabMessages)
  const f = useFormatters()
  const now = Date.now()
  return (
    <span
      title={f.date(at)}
      className={`block text-small ${at < now ? "text-waiting" : "text-tertiary"}`}
    >
      {t("aside.dueIn", { when: f.distance(at, now) })}
    </span>
  )
}

const Fact = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <>
    <dt className="text-small text-tertiary">{label}</dt>
    <dd className="min-w-0 text-body text-primary">{children}</dd>
  </>
)

const OnMerge = ({ on, children }: { readonly on: boolean; readonly children: string }) => (
  <li className={`flex items-center gap-1.5 text-small ${on ? "text-primary" : "text-tertiary"}`}>
    {on ? (
      <Check aria-hidden className="size-3.5 text-success-dot" />
    ) : (
      <X aria-hidden className="size-3.5" />
    )}
    {children}
  </li>
)

/** The facts of the merge request: its details. */
const Details = ({
  mergeRequest,
  facts,
  discussions,
}: {
  readonly mergeRequest: MergeRequest
  readonly facts: MergeRequestFacts
  readonly discussions: ReadonlyArray<Discussion>
}) => {
  const t = useT(GitLabMessages)
  const counts = discussionCountsOf(discussions)
  const threads = counts.unresolved + counts.resolved
  const changes = mergeRequest.extras.changesCount
  return (
    <Part title={t("aside.details")}>
      <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2.5">
        <Fact label={t("field.project")}>
          <span className="break-all">{mergeRequest.project}</span>
        </Fact>
        {facts.milestone === null ? null : (
          <Fact label={t("aside.milestone")}>
            {facts.milestone.url === null ? (
              facts.milestone.title
            ) : (
              <a
                href={facts.milestone.url}
                target="_blank"
                rel="noreferrer noopener"
                className="hover:text-accent hover:underline"
              >
                {facts.milestone.title}
              </a>
            )}
            {facts.milestone.dueDate === null ? null : (
              <DueDate at={Date.parse(facts.milestone.dueDate)} />
            )}
          </Fact>
        )}
        <Fact label={t("aside.created")}>
          <RelativeTime at={Date.parse(mergeRequest.createdAt)} />
        </Fact>
        <Fact label={t("aside.updated")}>
          <RelativeTime at={Date.parse(mergeRequest.updatedAt)} />
        </Fact>
        <Fact label={t("field.targetBranch")}>
          {facts.divergedCommits !== null && facts.divergedCommits > 0 ? (
            <span className="text-waiting">
              {t("aside.behind", { target: mergeRequest.targetBranch })}
            </span>
          ) : (
            <span className="font-mono text-mono-sm">{mergeRequest.targetBranch}</span>
          )}
        </Fact>
        {changes === null ? null : (
          <Fact label={t("aside.changes")}>
            {mergeRequest.extras.changesMore
              ? t("list.filesMore", { count: changes })
              : t("list.files", { count: changes })}
          </Fact>
        )}
        {threads === 0 ? null : (
          <Fact label={t("aside.threads")}>
            <span className={counts.unresolved > 0 ? "text-waiting" : "text-success"}>
              {t("aside.threadsResolved", { resolved: counts.resolved, total: threads })}
            </span>
          </Fact>
        )}
        <Fact label={t("aside.messages")}>{mergeRequest.extras.userNotesCount}</Fact>
        {facts.upvotes + facts.downvotes === 0 ? null : (
          <Fact label={t("aside.reactions")}>
            <span className="inline-flex items-center gap-3">
              {facts.upvotes === 0 ? null : (
                <span className="inline-flex items-center gap-1">
                  <ThumbsUp aria-label={t("aside.upvotes")} className="size-3.5 text-tertiary" />
                  {facts.upvotes}
                </span>
              )}
              {facts.downvotes === 0 ? null : (
                <span className="inline-flex items-center gap-1">
                  <ThumbsDown
                    aria-label={t("aside.downvotes")}
                    className="size-3.5 text-tertiary"
                  />
                  {facts.downvotes}
                </span>
              )}
            </span>
          </Fact>
        )}
        {facts.tasks === null ? null : (
          <Fact label={t("aside.tasks")}>
            {t("aside.tasksDone", { done: facts.tasks.completed, count: facts.tasks.count })}
          </Fact>
        )}
        <Fact label={t("aside.onMerge")}>
          <ul className="flex flex-col gap-0.5">
            <OnMerge on={facts.squash}>{t("aside.squash")}</OnMerge>
            <OnMerge on={facts.removeSourceBranch}>{t("aside.removeSource")}</OnMerge>
            <OnMerge on={facts.autoMerge}>{t("aside.autoMerge")}</OnMerge>
          </ul>
        </Fact>
        {facts.sha === null ? null : (
          <Fact label={t("aside.head")}>
            <span className="inline-flex items-center gap-1 font-mono text-mono-sm">
              {facts.sha.slice(0, 8)}
              <CopyButton value={facts.sha} label={t("aside.copySha")} size="sm" />
            </span>
          </Fact>
        )}
      </dl>
      {facts.mergeError === null ? null : (
        <p className="text-small text-danger">
          {t("aside.mergeError")} {facts.mergeError}
        </p>
      )}
    </Part>
  )
}

/**
 * The aside of the overview: who reviews, approvals, assignees, its workspace, what it is linked
 * to, what ran on it, details.
 */
export const MergeRequestAside = ({
  mergeRequest,
  facts,
  discussions,
  workspace,
  target,
}: {
  readonly mergeRequest: MergeRequest
  readonly facts: MergeRequestFacts
  readonly discussions: ReadonlyArray<Discussion>
  readonly workspace: WorkspaceChoice
  readonly target: TargetRef
}) => (
  <>
    <Reviewers mergeRequest={mergeRequest} />
    <Approvals mergeRequest={mergeRequest} facts={facts} />
    <Assignees people={mergeRequest.extras.assignees} />
    <Workspace choice={workspace} />
    <Links target={target} />
    <WhatRanHere target={target} />
    <Details mergeRequest={mergeRequest} facts={facts} discussions={discussions} />
  </>
)
