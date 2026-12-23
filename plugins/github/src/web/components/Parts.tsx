import type { TargetRef, WorkspaceChoice } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Avatar, RelativeTime } from "@daive/sdk/ui"
import { Markdown } from "@daive/sdk/ui/content"
import { hrefOf, TargetLinks, workspacesAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck, CircleDot, FolderGit2 } from "lucide-react"
import type { ReactNode } from "react"
import { GitHubMessages } from "../../messages.ts"
import type { Linked, Person } from "../../shared/model.ts"
import { openRoute, originOf, parseReference } from "../../shared/reference.ts"
import { type GitHubReference, referencesIn } from "../model/references.ts"

/** What the page of a pull request and the page of an issue share. */

/** An aside's part: its title, a count in grey, then its body. */
export const Part = ({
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

/** A line of the details: its name, then what it says. */
export const Fact = ({
  label,
  children,
}: {
  readonly label: string
  readonly children: ReactNode
}) => (
  <>
    <dt className="text-small text-tertiary">{label}</dt>
    <dd className="min-w-0 text-body text-primary">{children}</dd>
  </>
)

export const Facts = ({ children }: { readonly children: ReactNode }) => (
  <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2.5">{children}</dl>
)

/** The milestone, a link to it on GitHub. */
export const MilestoneFact = ({
  milestone,
}: {
  readonly milestone: { readonly title: string; readonly url: string | null } | null
}) => {
  const t = useT(GitHubMessages)
  if (milestone === null) return null
  return (
    <Fact label={t("field.milestone")}>
      {milestone.url === null ? (
        milestone.title
      ) : (
        <a
          href={milestone.url}
          target="_blank"
          rel="noreferrer noopener"
          className="hover:text-accent hover:underline"
        >
          {milestone.title}
        </a>
      )}
    </Fact>
  )
}

/** Who it is assigned to. */
export const Assignees = ({ people }: { readonly people: ReadonlyArray<Person> }) => {
  const t = useT(GitHubMessages)
  return (
    <Part title={t("field.assignees")} count={people.length}>
      {people.length === 0 ? (
        <p className="text-small text-tertiary">{t("aside.noAssignees")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {people.map((one) => (
            <li key={one.username} className="flex min-w-0 items-center gap-2 text-body">
              <Avatar name={one.name} src={one.avatarUrl ?? undefined} size="md" labelled={false} />
              <span className="min-w-0 flex-1 truncate text-primary">{one.name}</span>
            </li>
          ))}
        </ul>
      )}
    </Part>
  )
}

/** The workspaces of mine its repository is in, each a link to its page; why none when none is. */
export const WorkspacePart = ({ choice }: { readonly choice: WorkspaceChoice }) => {
  const t = useT(GitHubMessages)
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
 * "Linked to": the targets tied to it (the worktree a run made for it, the pull request that closes
 * it), its workspaces aside, which have their own part; hidden while it has none.
 */
export const LinksPart = ({ target }: { readonly target: TargetRef }) => {
  const t = useT(GitHubMessages)
  return (
    <section className="hidden flex-col gap-2.5 has-[li]:flex">
      <h2 className="text-body font-semibold text-primary">{t("aside.links")}</h2>
      <TargetLinks target={target} exceptKinds={["workspace"]} />
    </section>
  )
}

/** An issue or a pull request another one names: open or closed, its reference and its title. */
export const LinkedLine = ({
  linked,
  route,
}: {
  readonly linked: Linked
  readonly route: string
}) => {
  const t = useT(GitHubMessages)
  const Icon = linked.open ? CircleDot : CircleCheck
  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
      <Icon
        aria-hidden
        className={`size-3.5 shrink-0 ${linked.open ? "text-success-dot" : "text-tertiary"}`}
      />
      <span className="sr-only">{t(linked.open ? "badge.open" : "badge.closed")}</span>
      <a
        href={hrefOf(route)}
        className="min-w-0 truncate text-primary hover:text-accent hover:underline"
      >
        <span className="font-mono text-mono-sm text-secondary">{linked.reference}</span>{" "}
        {linked.title}
      </a>
    </span>
  )
}

/** Its page in Daive, `linked` being an issue or a pull request. */
export const routeOfLinked = (linked: Linked, kind: "issue" | "pr"): string => {
  const ref = parseReference(linked.reference)
  return ref === null ? "/p/github" : `/p/github/${kind}/${ref.repository}/${ref.number}`
}

/** A reference in a text, as GitHub links it: a pull request or an issue opens in Daive. */
const ReferenceLink = ({
  text,
  reference,
}: {
  readonly text: string
  readonly reference: GitHubReference
}) =>
  reference._tag === "Item" ? (
    <a href={hrefOf(openRoute(reference.ref))} className="font-medium text-accent hover:underline">
      {text}
    </a>
  ) : (
    <a
      href={reference.url}
      target="_blank"
      rel="noreferrer noopener"
      className="font-medium text-accent hover:underline"
    >
      {text}
    </a>
  )

/** The description, boxed, its references leading where GitHub's do. */
export const Description = ({
  source,
  cut,
  repository,
  url,
}: {
  readonly source: string
  readonly cut: boolean
  readonly repository: string
  readonly url: string
}) => {
  const t = useT(GitHubMessages)
  return (
    <section className="flex flex-col gap-3" aria-labelledby="github-description">
      <h2 id="github-description" className="text-heading text-primary">
        {t("field.description")}
      </h2>
      <div className="rounded-xl border border-default bg-raised px-5 py-4">
        {source.trim() === "" ? (
          <p className="text-body text-tertiary italic">{t("page.noDescription")}</p>
        ) : (
          <Markdown
            source={source}
            variant="conversation"
            references={(text) =>
              referencesIn(text, repository, originOf(url)).map((found) => ({
                start: found.start,
                end: found.end,
                chip: <ReferenceLink text={found.text} reference={found.reference} />,
              }))
            }
          />
        )}
      </div>
      {cut ? <MoreOnGitHub text={t("page.descriptionCut")} url={url} /> : null}
    </section>
  )
}

/** What Daive did not read, and the way to it. */
export const MoreOnGitHub = ({ text, url }: { readonly text: string; readonly url: string }) => {
  const t = useT(GitHubMessages)
  return (
    <p className="text-small text-secondary">
      {text}{" "}
      <a href={url} target="_blank" rel="noreferrer noopener" className="text-accent underline">
        {t("page.openOnGitHub")}
      </a>
    </p>
  )
}

/** Who wrote it, when, and when it last changed. */
export const Authored = ({
  author,
  createdAt,
  updatedAt,
}: {
  readonly author: Person
  readonly createdAt: string
  readonly updatedAt: string
}) => {
  const t = useT(GitHubMessages)
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-secondary">
      <Avatar name={author.name} src={author.avatarUrl ?? undefined} size="md" labelled={false} />
      <span>
        <span className="font-medium text-primary">{author.name}</span> {t("page.opened")}{" "}
        <RelativeTime at={Date.parse(createdAt)} />
      </span>
      <span aria-hidden className="text-disabled">
        ·
      </span>
      <span>
        {t("page.updatedShort")} <RelativeTime at={Date.parse(updatedAt)} />
      </span>
    </p>
  )
}
