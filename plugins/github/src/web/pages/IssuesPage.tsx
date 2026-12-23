import { pageField, targetKey } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Avatar,
  Button,
  FilterMenu,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  Pill,
  RelativeTime,
  Row,
  TargetListFrameView,
} from "@daive/sdk/ui"
import {
  ActionsMenu,
  ActivityBadge,
  hrefOf,
  LaunchOnSelected,
  loadableOf,
  NextStepButton,
  PagePart,
  type QueryUpdate,
  usePageContext,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { FolderGit2, MessageSquare, RefreshCw, Tag } from "lucide-react"
import { useState } from "react"
import { GitHubMessages } from "../../messages.ts"
import { type IssueItem, type IssuesState, PLUGIN_ID } from "../../shared/model.ts"
import { issueRoute, referenceOf } from "../../shared/reference.ts"
import {
  ISSUE_STAGE_LOOKS,
  LabelDot,
  Labels,
  STAGE_TEXT,
  STAGE_TONE,
} from "../components/looks.tsx"
import { Reference } from "../components/PullRequestRow.tsx"
import { SETTINGS_HREF } from "../components/Read.tsx"
import {
  LimitBanner,
  SyncBanner,
  SyncCutBanner,
  SyncError,
  SyncHeader,
  useRefresh,
  useSync,
} from "../components/Sync.tsx"
import { issuesAtom } from "../data/github.ts"
import {
  ISSUES_CODEC,
  type IssuesQuery,
  issueOptionsOf,
  issueRefOf,
  issuesModel,
  LISTED_STAGES,
} from "../model/issues.ts"
import { isNotRead, shownLabelsOf } from "../model/list.ts"
import { NotConfigured, OpenByReference, opensOnGitHub } from "./PullRequestsPage.tsx"

/** The one view of the list. */
const VIEW = "issues"

/**
 * An issue in the list: its stage's icon, its title with what Daive does on it and its type; its
 * reference, its labels and what it is part of; on the right its comments, its assignees and the
 * time, then the action recommended and the menu of its actions.
 */
const IssueRow = ({
  item,
  wanted,
}: {
  readonly item: IssueItem
  readonly wanted: ReadonlyArray<string>
}) => {
  const t = useT(GitHubMessages)
  const { issue, stage } = item
  const target = issueRefOf(issue)
  const look = ISSUE_STAGE_LOOKS[stage]
  const waits = issue.blockedBy.filter((one) => one.open)
  return (
    <Row
      href={hrefOf(issueRoute(issue))}
      titleHint={issue.title}
      leading={
        <span role="img" aria-label={t(`issueStage.${stage}`)} title={t(`issueStage.${stage}`)}>
          <look.icon aria-hidden className={`size-4 ${STAGE_TEXT[look.tone]}`} />
        </span>
      }
      title={issue.title}
      badges={
        <>
          <ActivityBadge target={target} />
          {issue.type === null ? null : (
            <span className="hidden @xl/list:inline-flex">
              <Pill>{issue.type}</Pill>
            </span>
          )}
        </>
      }
      meta={[
        <Reference key="ref" repository={issue.repository} number={issue.number} />,
        waits.length === 0 ? null : (
          <span key="blocked" data-hold className="text-waiting">
            {t("issue.waitsFor", { names: waits.map((one) => one.reference).join(", ") })}
          </span>
        ),
        issue.labels.length === 0 ? null : (
          <Labels key="labels" {...shownLabelsOf(issue.labels, 3, wanted)} />
        ),
      ]}
      trailing={
        <>
          {issue.commentsCount === 0 ? null : (
            <span
              title={t("issue.comments", { count: issue.commentsCount })}
              className="hidden items-center gap-1 text-small text-tertiary tabular-nums @xl/list:inline-flex"
            >
              <MessageSquare aria-hidden className="size-3.5" />
              <span aria-hidden>{issue.commentsCount}</span>
              <span className="sr-only">{t("issue.comments", { count: issue.commentsCount })}</span>
            </span>
          )}
          <span className="hidden items-center gap-1 @xl/list:inline-flex">
            {issue.assignees.slice(0, 3).map((one) => (
              <Avatar
                key={one.username}
                name={one.name}
                src={one.avatarUrl ?? undefined}
                size="sm"
              />
            ))}
          </span>
          <span className="hidden min-w-[4.5rem] text-right text-small whitespace-nowrap text-secondary @xl/list:inline">
            <RelativeTime at={Date.parse(issue.updatedAt)} />
          </span>
        </>
      }
      controls={
        <>
          <NextStepButton target={target} />
          <ActionsMenu targets={[target]} align="end" />
        </>
      }
    />
  )
}

/** The controls of the list: the repositories and the labels of the copied issues. */
const Filters = ({
  items,
  query,
  onQuery,
}: {
  readonly items: ReadonlyArray<IssueItem>
  readonly query: IssuesQuery
  readonly onQuery: QueryUpdate<IssuesQuery>
}) => {
  const t = useT(GitHubMessages)
  const options = issueOptionsOf(items)
  return (
    <>
      <FilterMenu
        label={t("field.repository")}
        icon={FolderGit2}
        options={options.repositories.map(([value, count]) => ({ value, label: value, count }))}
        value={query.repository}
        onChange={(repository) => onQuery((now) => ({ ...now, repository }))}
      />
      <FilterMenu
        label={t("field.labels")}
        icon={Tag}
        options={options.labels.map(({ label, count }) => ({
          value: label.name,
          label: label.name,
          count,
          leading: <LabelDot color={label.color} />,
        }))}
        value={query.labels}
        onChange={(labels) => onQuery((now) => ({ ...now, labels }))}
      />
    </>
  )
}

type Ready = Extract<IssuesState, { readonly _tag: "Ready" }>

const ReadyIssues = ({ state }: { readonly state: Ready }) => {
  const t = useT(GitHubMessages)
  const [query, onQuery] = useRouteQuery(ISSUES_CODEC)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const { items, status } = state
  // Rows of this run's read, or those the store kept: never an empty list GitHub did not give.
  const read = items.length > 0 || (status !== null && status.readAt !== null)
  if (!read) {
    return status !== null && isNotRead(status) ? (
      <SyncError of="issues" status={status} settingsHref={SETTINGS_HREF} />
    ) : (
      <ListSkeleton />
    )
  }
  const model = issuesModel(items, query)
  const chosen = model.rows
    .map((item) => issueRefOf(item.issue))
    .filter((ref) => selected.has(targetKey(ref)))
  return (
    <div className="flex flex-col gap-4">
      <PagePart
        part={{
          owner: PLUGIN_ID,
          kind: "issueList",
          fields: {
            stage: pageField.technical(query.stage),
            filter: pageField.written(query.q),
            rows: pageField.technical(model.rows.length),
            loaded: pageField.technical(model.loaded),
            visible: pageField.reference(model.rows.map((item) => referenceOf(item.issue))),
          },
        }}
      />
      <SyncBanner status={status} settingsHref={SETTINGS_HREF} read={read} />
      <LimitBanner limit={state.limit} />
      <SyncCutBanner cut={state.cut} settingsHref={SETTINGS_HREF} />
      <TargetListFrameView
        groups={[
          {
            view: { id: VIEW, label: GitHubMessages.text("nav.issues") },
            all: model.all,
            stages: LISTED_STAGES.map((id) => ({
              id,
              label: GitHubMessages.text(`issueStage.${id}`),
              rule: GitHubMessages.text(`issueStage.${id}.rule`),
              empty: GitHubMessages.text(`issueStage.${id}.empty`),
              tone: STAGE_TONE[ISSUE_STAGE_LOOKS[id].tone],
              icon: ISSUE_STAGE_LOOKS[id].icon,
              attention: false,
              count: model.counts[id],
            })),
          },
        ]}
        view={VIEW}
        stage={query.stage}
        onSelect={(_view, stage) =>
          onQuery((now) => ({
            ...now,
            stage: LISTED_STAGES.find((one) => one === stage) ?? null,
          }))
        }
        rule={
          query.stage === null ? undefined : GitHubMessages.text(`issueStage.${query.stage}.rule`)
        }
        empty={GitHubMessages.text(
          query.stage === null ? "issues.empty" : `issueStage.${query.stage}.empty`,
        )}
        filter={query.q}
        onFilterChange={(q) => onQuery((now) => ({ ...now, q }))}
        filterPlaceholder={t("issues.search")}
        loaded={model.loaded}
        total={null}
        matching={model.matching}
        toolbar={<Filters items={items} query={query} onQuery={onQuery} />}
        extras={chosen.length === 0 ? undefined : <LaunchOnSelected targets={chosen} />}
        onClearFilters={() => onQuery((now) => ({ ...now, q: "", repository: [], labels: [] }))}
      >
        <div className="@container/list min-w-0">
          <List
            aria-label={t("nav.issues")}
            items={model.rows}
            getKey={(item) => targetKey(issueRefOf(item.issue))}
            selection={{ selected, onChange: setSelected }}
            selectLabel={(item) => t("list.select", { reference: referenceOf(item.issue) })}
            onKey={(event, item) => opensOnGitHub(event, item.issue.url)}
            renderRow={(item) => <IssueRow item={item} wanted={query.labels} />}
          />
        </div>
      </TargetListFrameView>
    </div>
  )
}

/** `#/p/github/issues`: the open issues my searches bring, by what each needs next. */
export const IssuesPage = () => {
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("issues") },
  })
  const t = useT(GitHubMessages)
  const issues = useAtomValue(issuesAtom)
  const sync = useSync("issues")
  const refresh = useRefresh("issues")
  const ready = AsyncResult.isSuccess(issues) && issues.value._tag === "Ready" ? issues.value : null
  return (
    <Page
      width="full"
      header={
        <PageHeader
          title={t("nav.issues")}
          documentTitle={t("nav.issues")}
          description={t("issues.subtitle")}
          toolbar={
            ready === null ? undefined : (
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <OpenByReference origin={ready.origin} />
                <span className="flex h-control-md items-center gap-3">
                  <SyncHeader status={sync} />
                  <Button
                    variant="secondary"
                    icon={RefreshCw}
                    onClick={refresh}
                    pending={sync?.state === "reading"}
                  >
                    {t("list.refresh")}
                  </Button>
                </span>
              </div>
            )
          }
        />
      }
    >
      <AsyncContent
        state={loadableOf(issues)}
        skeleton={<ListSkeleton />}
        errorTitle={t("list.notRead.issues")}
      >
        {(state) =>
          state._tag === "NotConfigured" ? <NotConfigured /> : <ReadyIssues state={state} />
        }
      </AsyncContent>
    </Page>
  )
}
