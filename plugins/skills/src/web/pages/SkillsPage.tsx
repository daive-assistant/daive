import { issueText, pageField } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Banner,
  Button,
  CopyButton,
  EmptyState,
  FilterButton,
  Highlight,
  ListSkeleton,
  Menu,
  Page,
  PageHeader,
  RefreshButton,
  RelativeTime,
  rangesOf,
  SearchField,
  Tooltip,
} from "@daive/sdk/ui"
import {
  causeTextOf,
  DraftsSection,
  hrefOf,
  loadableOf,
  pluginRoute,
  type QueryUpdate,
  useHost,
  usePageContext,
  useQuery,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  ArrowDown,
  ChevronDown,
  ChevronRight,
  Eye,
  FileText,
  Folder,
  FolderGit2,
  LayoutTemplate,
  Link2,
  Pencil,
  PenLine,
  Plus,
  Puzzle,
  Sparkles,
  TriangleExclamationPoint,
  WandSparkles,
} from "lucide-react"
import { type ReactNode, useEffect, useId, useState } from "react"
import { SkillsMessages } from "../../messages.ts"
import { isUserInvocable } from "../../shared/rules.ts"
import { placeOfOrigin, type SkillIndexState, type SkillSummary } from "../../shared/skill.ts"
import { MakeAgentButton } from "../components/AgentDialog.tsx"
import { AuthorDialog } from "../components/AuthorDialog.tsx"
import {
  INVOCATION_ICONS,
  InvocationBadge,
  PlaceBadge,
  ShadowedBadge,
} from "../components/badges.tsx"
import { SkillActions } from "../components/SkillActions.tsx"
import { useDraftsBeingWritten } from "../components/SkillDock.tsx"
import {
  discardSkillDraftAtom,
  PLUGIN_ID,
  refreshSkillsAtom,
  skillDraftsAtom,
  skillsAtom,
} from "../data/atoms.ts"
import {
  editorPath,
  FILTER_CODEC,
  filterSkills,
  INVOCATION_FILTERS,
  type ListFilter,
  matchesInvocation,
  matchesPlace,
  matchesQuery,
  NO_FILTER,
  placeFilterOf,
  skillKey,
} from "../model/list.ts"

/** The filters of the list: search, invocation, place, and the count. */
const Toolbar = ({
  skills,
  shown,
  filter,
  onChange,
}: {
  readonly skills: ReadonlyArray<SkillSummary>
  readonly shown: number
  readonly filter: ListFilter
  readonly onChange: QueryUpdate<ListFilter>
}) => {
  const t = useT(SkillsMessages)
  const found = skills.filter((skill) => matchesQuery(skill, filter.query))
  const places: ReadonlyArray<{
    readonly value: string
    readonly label: string
    readonly icon?: typeof Puzzle
  }> = [
    { value: "all", label: t("filter.allPlaces") },
    { value: "mine", label: t("filter.mine") },
    ...[
      ...new Map(
        skills
          .filter((skill) => skill.place._tag === "Workspace")
          .map((skill) => [placeFilterOf(skill.place), skill.placeName ?? ""] as const),
      ),
    ].map(([value, label]) => ({ value, label, icon: FolderGit2 })),
    { value: "plugins", label: t("filter.plugins"), icon: Puzzle },
  ]
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          value={filter.query}
          onChange={(query) => onChange((now) => ({ ...now, query }))}
          placeholder={t("filter.search")}
          aria-label={t("filter.searchLabel")}
          className="w-64"
        />
        <fieldset className="flex flex-wrap gap-1.5">
          <legend className="sr-only">{t("filter.invocation")}</legend>
          {INVOCATION_FILTERS.map((value) => {
            const count = found.filter(
              (skill) => matchesPlace(skill, filter.place) && matchesInvocation(skill, value),
            ).length
            const active = filter.invocation === value
            if (count === 0 && !active && value !== "all") return null
            return (
              <FilterButton
                key={value}
                label={t(`filter.${value}`)}
                icon={
                  value === "all"
                    ? undefined
                    : value === "issues"
                      ? TriangleExclamationPoint
                      : (INVOCATION_ICONS[value] as typeof Puzzle)
                }
                count={count}
                active={active}
                danger={value === "issues"}
                onClick={() => onChange((now) => ({ ...now, invocation: value }))}
              />
            )
          })}
        </fieldset>
        <p className="ml-auto text-small text-secondary tabular-nums">
          {shown === skills.length
            ? t("list.count", { count: skills.length })
            : t("list.countOf", { shown, total: skills.length })}
        </p>
      </div>
      <fieldset className="flex flex-wrap gap-1.5">
        <legend className="sr-only">{t("filter.place")}</legend>
        {places.map((option) => {
          const count = found.filter(
            (skill) =>
              matchesInvocation(skill, filter.invocation) && matchesPlace(skill, option.value),
          ).length
          const active = filter.place === option.value
          if (count === 0 && !active && option.value !== "all") return null
          return (
            <FilterButton
              key={option.value}
              label={option.label}
              icon={option.icon}
              count={count}
              active={active}
              onClick={() => onChange((now) => ({ ...now, place: option.value }))}
            />
          )
        })}
      </fieldset>
    </div>
  )
}

const SortButton = ({
  active,
  onClick,
  children,
}: {
  readonly active: boolean
  readonly onClick: () => void
  readonly children: ReactNode
}) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex items-center gap-1 font-medium transition-colors hover:text-primary data-active:text-primary"
    data-active={active ? "" : undefined}
  >
    {children}
    <ArrowDown aria-hidden className={`size-3 ${active ? "opacity-100" : "opacity-0"}`} />
  </button>
)

/** A detail of an unfolded row: a label and its value. */
const Detail = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-0.5">
    <dt className="text-small font-medium text-secondary">{label}</dt>
    <dd className="min-w-0 text-small text-primary">{children}</dd>
  </div>
)

/** A skill once unfolded: its actions, its problems, where it is, its arguments, tools, files. */
const SkillDetails = ({ skill }: { readonly skill: SkillSummary }) => {
  const t = useT(SkillsMessages)
  return (
    <div className="flex flex-col gap-3">
      <SkillActions skill={skill} />
      {skill.issues.length === 0 ? null : (
        <ul className="flex flex-col gap-1">
          {skill.issues.map((issue, index) => (
            <li key={index} className="flex items-start gap-1.5 text-small text-danger">
              <TriangleExclamationPoint aria-hidden className="mt-0.5 size-3.5 shrink-0" />
              <TextView text={issueText(issue)} />
            </li>
          ))}
        </ul>
      )}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Detail label={t("details.folder")}>
          <code className="font-mono text-small break-all">{skill.path}</code>
          {skill.linkTarget === null ? null : (
            <span className="mt-0.5 flex items-center gap-1 text-secondary">
              <Link2 aria-hidden className="size-3.5 shrink-0" />
              <code className="font-mono text-small break-all">
                {t("details.link", { target: skill.linkTarget })}
              </code>
            </span>
          )}
        </Detail>
        {skill.arguments.length === 0 ? null : (
          <Detail label={t("details.arguments")}>
            <span className="flex flex-wrap gap-1">
              {skill.arguments.map((name) => (
                <code key={name} className="rounded bg-sunken px-1 font-mono text-small">
                  ${name}
                </code>
              ))}
            </span>
          </Detail>
        )}
        {skill.allowedTools.length === 0 ? null : (
          <Detail label={t("details.tools")}>
            <span className="flex flex-wrap gap-1">
              {skill.allowedTools.map((rule) => (
                <code key={rule} className="rounded bg-sunken px-1 font-mono text-small">
                  {rule}
                </code>
              ))}
            </span>
          </Detail>
        )}
        {skill.model === null ? null : (
          <Detail label={t("details.model")}>
            <code className="font-mono text-small">{skill.model}</code>
          </Detail>
        )}
        {skill.context === "fork" ? (
          <Detail label={t("details.context")}>
            {t("details.fork")}
            {skill.agent === null ? null : (
              <>
                {" · "}
                <code className="font-mono text-small">{skill.agent}</code>
              </>
            )}
          </Detail>
        ) : null}
        <Detail label={t("details.files", { count: skill.fileCount })}>
          <ul className="flex flex-col gap-0.5">
            {skill.files.map((file) => (
              <li key={file} className="flex items-center gap-1.5">
                {file.includes(".") ? (
                  <FileText aria-hidden className="size-3.5 shrink-0 text-secondary" />
                ) : (
                  <Folder aria-hidden className="size-3.5 shrink-0 text-secondary" />
                )}
                <code className="truncate font-mono text-small">{file}</code>
              </li>
            ))}
            {skill.fileCount > skill.files.length ? (
              <li className="text-secondary">
                {t("details.more", { count: skill.fileCount - skill.files.length })}
              </li>
            ) : null}
          </ul>
        </Detail>
      </dl>
    </div>
  )
}

const SkillRow = ({
  skill,
  query,
  unfolded,
  onToggle,
}: {
  readonly skill: SkillSummary
  readonly query: string
  readonly unfolded: boolean
  readonly onToggle: () => void
}) => {
  const t = useT(SkillsMessages)
  const details = useId()
  const invocable = isUserInvocable(skill.invocation)
  return (
    <>
      <tr
        data-testid={`skill-${skill.place._tag === "Mine" ? "mine" : skill.placeName}-${skill.folder}`}
        className={`align-top transition-colors hover:bg-hover ${unfolded ? "bg-sunken/50" : ""}`}
      >
        <td className="p-0">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={unfolded}
            aria-controls={details}
            className="flex w-full min-w-0 items-start gap-2.5 py-3 pr-4 pl-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <ChevronRight
              aria-hidden
              className={`mt-1.5 size-4 shrink-0 text-tertiary transition-transform ${unfolded ? "rotate-90" : ""}`}
            />
            <span
              className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${
                skill.blocked ? "bg-danger-soft text-danger" : "bg-accent-soft text-accent"
              }`}
            >
              <WandSparkles aria-hidden className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-mono text-small font-semibold text-primary">
                  {invocable ? <span className="text-tertiary">/</span> : null}
                  <Highlight text={skill.command} ranges={rangesOf(skill.command, query)} />
                </span>
                {skill.argumentHint === null ? null : (
                  <span className="max-w-full truncate font-mono text-small text-tertiary">
                    {skill.argumentHint}
                  </span>
                )}
                <PlaceBadge skill={skill} />
                {skill.issues.length === 0 ? null : (
                  <Badge tone="danger" icon={TriangleExclamationPoint}>
                    {t("list.problems", { count: skill.issues.length })}
                  </Badge>
                )}
                {skill.shadowedBy === null ? null : <ShadowedBadge by={skill.shadowedBy} />}
              </span>
              <span
                className={`mt-0.5 text-small leading-relaxed text-secondary ${unfolded ? "block" : "line-clamp-2"}`}
              >
                {skill.description === null ? (
                  <span className="italic">{t("list.noDescription")}</span>
                ) : (
                  <Highlight text={skill.description} ranges={rangesOf(skill.description, query)} />
                )}
              </span>
              <span className="mt-1.5 block @xl:hidden">
                <InvocationBadge invocation={skill.invocation} command={skill.command} />
              </span>
            </span>
          </button>
        </td>
        <td className="hidden px-4 py-3 @xl:table-cell">
          <InvocationBadge invocation={skill.invocation} command={skill.command} />
        </td>
        <td className="hidden px-4 py-3.5 text-small text-secondary @3xl:table-cell">
          {skill.updatedAt === null ? "—" : <RelativeTime at={skill.updatedAt} />}
        </td>
        <td className="py-2.5 pr-3">
          <div className="flex items-center justify-end gap-1">
            {invocable ? (
              <CopyButton
                value={`/${skill.command}`}
                label={t("list.copy", { command: skill.command })}
                size="sm"
              />
            ) : null}
            <MakeAgentButton skill={skill} />
            <Tooltip content={skill.writable ? t("list.edit") : t("list.view")}>
              <Button
                size="sm"
                variant="ghost"
                icon={skill.writable ? Pencil : Eye}
                href={hrefOf(pluginRoute(PLUGIN_ID, editorPath(skill)))}
                aria-label={`${skill.writable ? t("list.edit") : t("list.view")} /${skill.command}`}
              />
            </Tooltip>
          </div>
        </td>
      </tr>
      {unfolded ? (
        <tr id={details} className="bg-sunken/50">
          <td colSpan={4} className="px-3 pt-0 pb-4 sm:pl-[4.25rem]">
            <SkillDetails skill={skill} />
          </td>
        </tr>
      ) : null}
    </>
  )
}

/** "New skill": with Claude, by hand, or from a starting point. */
export const NewSkillMenu = ({
  onCreateWithClaude,
}: {
  readonly onCreateWithClaude: () => void
}) => {
  const t = useT(SkillsMessages)
  return (
    <Menu
      aria-label={t("new.menu")}
      align="end"
      width="wide"
      trigger={
        <Button variant="primary" icon={Plus} iconEnd={ChevronDown}>
          {t("new.menu")}
        </Button>
      }
      items={[
        {
          key: "claude",
          label: t("new.withClaude"),
          description: t("new.withClaudeHint"),
          icon: Sparkles,
          tint: "violet",
          onSelect: onCreateWithClaude,
        },
        {
          key: "form",
          label: t("new.myself"),
          description: t("new.myselfHint"),
          icon: PenLine,
          href: hrefOf(pluginRoute(PLUGIN_ID, "/new")),
        },
        {
          key: "start",
          label: t("new.startingPoint"),
          description: t("new.startingPointHint"),
          icon: LayoutTemplate,
          href: hrefOf(pluginRoute(PLUGIN_ID, "/starting-points")),
        },
      ]}
    />
  )
}

/** The list with its filters, once read. */
const SkillsList = ({
  state,
  filter,
  onFilter,
}: {
  readonly state: SkillIndexState
  readonly filter: ListFilter
  readonly onFilter: QueryUpdate<ListFilter>
}) => {
  const t = useT(SkillsMessages)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const shown = filterSkills(state.skills, filter)
  const toggle = (key: string) =>
    setUnfolded((previous) => {
      const next = new Set(previous)
      if (!next.delete(key)) next.add(key)
      return next
    })
  return (
    <div className="flex flex-col gap-3">
      <Toolbar skills={state.skills} shown={shown.length} filter={filter} onChange={onFilter} />
      {shown.length === 0 ? (
        <EmptyState
          size="section"
          framed
          title={t("list.noMatch")}
          primary={
            <Button variant="secondary" onClick={() => onFilter(() => NO_FILTER)}>
              {t("list.showAll")}
            </Button>
          }
        />
      ) : (
        <div className="@container overflow-hidden rounded-xl border border-default bg-raised shadow-xs">
          <table className="w-full table-fixed text-body">
            <thead className="border-b border-default bg-sunken/60 text-left text-small font-medium text-secondary">
              <tr>
                <th
                  scope="col"
                  aria-sort={filter.sort === "name" ? "ascending" : undefined}
                  className="py-2.5 pr-4 pl-11 font-medium"
                >
                  <SortButton
                    active={filter.sort === "name"}
                    onClick={() => onFilter((now) => ({ ...now, sort: "name" }))}
                  >
                    {t("list.skill")}
                  </SortButton>
                </th>
                <th scope="col" className="hidden w-40 px-4 py-2.5 font-medium @xl:table-cell">
                  {t("filter.invocation")}
                </th>
                <th
                  scope="col"
                  aria-sort={filter.sort === "updated" ? "descending" : undefined}
                  className="hidden w-36 px-4 py-2.5 font-medium @3xl:table-cell"
                >
                  <SortButton
                    active={filter.sort === "updated"}
                    onClick={() => onFilter((now) => ({ ...now, sort: "updated" }))}
                  >
                    {t("list.updated")}
                  </SortButton>
                </th>
                <th scope="col" className="w-36 py-2.5 pr-3">
                  <span className="sr-only">{t("list.actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {shown.map((skill) => (
                <SkillRow
                  key={skillKey(skill)}
                  skill={skill}
                  query={filter.query}
                  unfolded={unfolded.has(skillKey(skill))}
                  onToggle={() => toggle(skillKey(skill))}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/** `/p/skills`: every skill Claude Code finds for me; `?create=claude` opens "Create with Claude". */
export const SkillsPage = () => {
  usePageContext({
    owner: PLUGIN_ID,
    kind: "page",
    fields: { page: pageField.technical("skills") },
  })
  const t = useT(SkillsMessages)
  const skills = useAtomValue(skillsAtom)
  const host = useHost()
  const writing = useDraftsBeingWritten()
  const drafts = useAtomValue(skillDraftsAtom)
  const discardDraft = useAtomSet(discardSkillDraftAtom, { mode: "promiseExit" })
  const draftList = AsyncResult.isSuccess(drafts) ? drafts.value : []
  const refresh = useAtomSet(refreshSkillsAtom, { mode: "promiseExit" })
  const [refreshing, setRefreshing] = useState(false)
  const [filter, setFilter] = useRouteQuery(FILTER_CODEC)
  const asked = useQuery().get("create") === "claude"
  const [authoring, setAuthoring] = useState(asked)
  // The palette's "Create with Claude": opens the dialog, then leaves the address as it was
  // (the filter's codec does not keep `create`).
  useEffect(() => {
    if (!asked) return
    setAuthoring(true)
    setFilter((now) => now)
  }, [asked, setFilter])
  const create = () => setAuthoring(true)
  const workspace = filter.place.startsWith("w:") ? filter.place.slice(2) : null
  return (
    <Page
      header={
        <PageHeader
          title={t("page.title")}
          documentTitle={t("page.title")}
          description={t("page.description")}
          actions={
            <>
              <Tooltip content={t("list.refreshHint")}>
                <span className="inline-flex">
                  <RefreshButton
                    refreshing={refreshing}
                    label={t("list.refresh")}
                    onClick={async () => {
                      setRefreshing(true)
                      await refresh({ payload: undefined })
                      setRefreshing(false)
                    }}
                  />
                </span>
              </Tooltip>
              <NewSkillMenu onCreateWithClaude={create} />
            </>
          }
        />
      }
    >
      <AsyncContent
        state={loadableOf(skills)}
        skeleton={<ListSkeleton />}
        errorTitle={t("list.errorTitle")}
      >
        {(state) => (
          <div className="flex flex-col gap-3">
            <DraftsSection
              drafts={draftList}
              loading={AsyncResult.isInitial(drafts)}
              failure={
                AsyncResult.isFailure(drafts) ? (
                  <TextView text={causeTextOf(drafts.cause)} />
                ) : undefined
              }
              writing={(id) => writing.has(id)}
              routeOf={(id) => pluginRoute(PLUGIN_ID, `/d/${id}`)}
              icon={WandSparkles}
              originOf={(origin) => {
                const { place, start } = placeOfOrigin(origin)
                const workspaceName =
                  place._tag === "Workspace"
                    ? (state.places.find(
                        (one) =>
                          one.place._tag === "Workspace" && one.place.workspace === place.workspace,
                      )?.placeName ?? place.workspace)
                    : null
                const words = [
                  workspaceName === null
                    ? null
                    : t("draft.forWorkspace", { workspace: workspaceName }),
                  start === null ? null : t("draft.fromStart", { id: start }),
                ].filter((one) => one !== null)
                return words.length === 0 ? null : words.join(" · ")
              }}
              onDiscard={async (id) => {
                const exit = await discardDraft({ payload: { id } })
                if (Exit.isFailure(exit)) {
                  host.toast({
                    tone: "danger",
                    title: SkillsMessages.text("draft.discardFailed"),
                    body: causeTextOf(exit.cause),
                  })
                }
              }}
              testId="skill-drafts"
            />
            {state.failures.map((failure, index) => (
              <Banner key={index} tone="danger">
                <TextView text={failure.message} />
              </Banner>
            ))}
            {state.skills.length === 0 ? (
              <EmptyState
                size="section"
                framed
                icon={WandSparkles}
                title={t("empty.title")}
                description={t("empty.description")}
                primary={
                  <Button variant="primary" icon={Sparkles} onClick={create}>
                    {t("new.withClaude")}
                  </Button>
                }
                secondary={
                  <Button
                    variant="secondary"
                    icon={PenLine}
                    href={hrefOf(pluginRoute(PLUGIN_ID, "/new"))}
                  >
                    {t("new.myself")}
                  </Button>
                }
              />
            ) : (
              <SkillsList state={state} filter={filter} onFilter={setFilter} />
            )}
            {authoring ? (
              <AuthorDialog
                state={state}
                workspace={workspace}
                onClose={() => setAuthoring(false)}
              />
            ) : null}
          </div>
        )}
      </AsyncContent>
    </Page>
  )
}
