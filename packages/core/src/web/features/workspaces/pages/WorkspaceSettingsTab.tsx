import {
  DEFAULT_RADAR_IGNORE,
  pageField,
  type Workspace,
  type WorktreePolicy,
  type WorktreeRecipe,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Button,
  Card,
  CopyButton,
  EmptyState,
  Field,
  FormActionBar,
  FormSection,
  Input,
  MiddleTruncate,
  SkeletonText,
  Switch,
  Textarea,
  toast,
} from "@daive/sdk/ui"
import { hrefOf, Link, navigate, type PageProps, usePageContext } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowLeft, FolderGit2, Trash } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { SettingsFrame } from "../../settings/index.ts"
import { RecipeFields } from "../components/RecipeFields.tsx"
import { RemoveWorkspaceDialog } from "../components/RemoveWorkspaceDialog.tsx"
import { type Refusal, refusalOf } from "../components/refusal.tsx"
import { WorkspaceIcon } from "../components/WorkspaceIcon.tsx"
import { updateWorkspaceAtom, workspacesAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import {
  type RadarDraft,
  radarDraftOf,
  radarPolicyOf,
  sameRadarDraft,
} from "../model/radarPolicyModel.ts"
import { sameRecipe } from "../model/recipeModel.ts"
import { policyPreviewOf, SAMPLE_NAME } from "../model/workspacesModel.ts"

interface Draft {
  readonly name: string
  readonly worktrees: WorktreePolicy
  readonly recipe: WorktreeRecipe
  readonly radar: RadarDraft
}

const draftOf = (workspace: Workspace): Draft => ({
  name: workspace.name,
  worktrees: workspace.worktrees,
  recipe: workspace.recipe,
  radar: radarDraftOf(workspace.radar),
})

const sameDraft = (a: Draft, b: Draft) =>
  a.name === b.name &&
  a.worktrees.root === b.worktrees.root &&
  a.worktrees.branch === b.worktrees.branch &&
  sameRecipe(a.recipe, b.recipe) &&
  sameRadarDraft(a.radar, b.radar)

/**
 * What cannot be changed here, read as text and not as a field: the whole value, its middle cut
 * when too long (never its end), copyable.
 */
const ReadOnlyValue = ({
  id,
  describedBy,
  value,
  copyLabel,
}: {
  readonly id: string
  readonly describedBy: string | undefined
  readonly value: string
  readonly copyLabel?: string
}) => (
  <div
    id={id}
    aria-describedby={describedBy}
    className="flex h-control-md min-w-0 items-center gap-2 rounded-lg bg-sunken pr-1 pl-3 ring-1 ring-subtle ring-inset"
  >
    <MiddleTruncate text={value} className="min-w-0 flex-1 font-mono text-mono-sm text-primary" />
    <CopyButton value={value} size="sm" label={copyLabel} />
  </div>
)

const Form = ({ workspace }: { readonly workspace: Workspace }) => {
  const t = useT(WorkspacesWebMessages)
  const update = useAtomSet(updateWorkspaceAtom, { mode: "promiseExit" })
  const [draft, setDraft] = useState(() => draftOf(workspace))
  const [saved, setSaved] = useState(() => draftOf(workspace))
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const [removing, setRemoving] = useState(false)

  // Changed elsewhere (another tab): taken when nothing is being edited here.
  useEffect(() => {
    const next = draftOf(workspace)
    setSaved((current) => {
      if (sameDraft(current, next)) return current
      setDraft((editing) => (sameDraft(editing, current) ? next : editing))
      return next
    })
  }, [workspace])

  const dirty = !sameDraft(draft, saved)
  const preview = policyPreviewOf(workspace, draft.worktrees)
  const fieldError = (at: string): ReactNode => {
    const text =
      refusal?.fields.get(at) ??
      (at === "radar.ignore"
        ? [...(refusal?.fields ?? [])].find(([key]) => key.startsWith("radar.ignore."))?.[1]
        : undefined)
    return text === undefined ? undefined : <TextView text={text} />
  }

  const save = async () => {
    setPending(true)
    const exit = await update({
      payload: {
        id: workspace.id,
        ...(draft.name === saved.name ? {} : { name: draft.name }),
        ...(draft.worktrees === saved.worktrees ? {} : { worktrees: draft.worktrees }),
        ...(sameRecipe(draft.recipe, saved.recipe) ? {} : { recipe: draft.recipe }),
        ...(sameRadarDraft(draft.radar, saved.radar) ? {} : { radar: radarPolicyOf(draft.radar) }),
      },
    })
    setPending(false)
    setRefusal(refusalOf(exit))
    if (Exit.isSuccess(exit)) {
      const next = draftOf(exit.value)
      setSaved(next)
      setDraft(next)
      toast({ tone: "success", title: t("saved") })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault()
          if (dirty) void save()
        }}
      >
        <FormSection id="general" title={t("generalSection")} variant="card">
          <Field label={t("name")} help={t("nameHelp")} error={fieldError("name")}>
            {(ids) => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                value={draft.name}
                invalid={refusal?.fields.has("name")}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            )}
          </Field>
          <Field label={t("folder")} help={t("pathHelp")}>
            {(ids) => (
              <ReadOnlyValue
                id={ids.id}
                describedBy={ids.describedBy}
                value={workspace.path}
                copyLabel={t("copyPath")}
              />
            )}
          </Field>
          <Field label={t("idLabel")} help={t("idHelp")}>
            {(ids) => (
              <ReadOnlyValue id={ids.id} describedBy={ids.describedBy} value={workspace.id} />
            )}
          </Field>
        </FormSection>
        {workspace.kind !== "git" ? null : (
          <FormSection
            id="worktrees"
            title={t("worktreesSection")}
            description={t("worktreesSectionDescription")}
            variant="card"
          >
            <Field label={t("rootLabel")} help={t("rootHelp")} error={fieldError("worktrees.root")}>
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={draft.worktrees.root}
                  invalid={refusal?.fields.has("worktrees.root")}
                  className="font-mono"
                  spellCheck={false}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      worktrees: { ...draft.worktrees, root: event.target.value },
                    })
                  }
                />
              )}
            </Field>
            <Field
              label={t("templateLabel")}
              help={t("templateHelp")}
              error={fieldError("worktrees.branch")}
            >
              {(ids) => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={draft.worktrees.branch}
                  invalid={refusal?.fields.has("worktrees.branch")}
                  className="font-mono"
                  spellCheck={false}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      worktrees: { ...draft.worktrees, branch: event.target.value },
                    })
                  }
                />
              )}
            </Field>
            <div
              aria-live="polite"
              className="flex flex-col gap-1 rounded-lg border border-subtle bg-sunken px-3 py-2.5"
            >
              <span className="text-caption text-tertiary">{t("previewLabel")}</span>
              <span className="text-small text-primary">
                {t("previewBranch", { name: SAMPLE_NAME, branch: preview.branch })}
              </span>
              <span className="truncate font-mono text-mono-sm text-secondary" title={preview.path}>
                {t("previewFolder", { path: preview.path })}
              </span>
            </div>
          </FormSection>
        )}
        {workspace.kind !== "git" ? null : (
          <RecipeFields
            workspace={workspace}
            recipe={draft.recipe}
            onChange={(recipe) => setDraft({ ...draft, recipe })}
            errorOf={fieldError}
          />
        )}
        {workspace.kind !== "git" ? null : (
          <FormSection
            id="radar"
            title={t("radarSection")}
            description={t("radarSectionDescription")}
            variant="card"
          >
            <Switch
              checked={draft.radar.watch}
              onChange={(watch) => setDraft({ ...draft, radar: { ...draft.radar, watch } })}
              label={t("radarWatch")}
              description={t("radarWatchHelp")}
            />
            <Field
              label={t("radarIgnoreLabel")}
              help={t("radarIgnoreHelp")}
              error={fieldError("radar.ignore")}
            >
              {(ids) => (
                <Textarea
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  value={draft.radar.ignore}
                  invalid={refusal?.fields.has("radar.ignore")}
                  mono
                  spellCheck={false}
                  autosize={{ minRows: 3, maxRows: 10 }}
                  placeholder={t("radarIgnorePlaceholder")}
                  disabled={!draft.radar.watch}
                  onChange={(event) =>
                    setDraft({ ...draft, radar: { ...draft.radar, ignore: event.target.value } })
                  }
                />
              )}
            </Field>
            <div className="flex flex-col gap-1 rounded-lg border border-subtle bg-sunken px-3 py-2.5">
              <span className="text-caption text-tertiary">{t("radarDefaultsLabel")}</span>
              <ul className="flex flex-col font-mono text-mono-sm text-tertiary">
                {DEFAULT_RADAR_IGNORE.map((pattern) => (
                  <li key={pattern}>{pattern}</li>
                ))}
              </ul>
            </div>
          </FormSection>
        )}
        <FormActionBar
          persistent
          width="full"
          dirty={dirty}
          pending={pending}
          onSave={() => void save()}
          onDiscard={() => {
            setDraft(saved)
            setRefusal(null)
          }}
          error={refusal === null ? undefined : <TextView text={refusal.message} />}
        />
      </form>
      <Card tone="danger">
        {/* The layout inside the card's padding: the card itself is a column. */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h3 className="text-heading text-primary">{t("dangerSection")}</h3>
            <p className="text-small text-secondary">{t("dangerDescription")}</p>
          </div>
          <Button variant="danger" icon={Trash} onClick={() => setRemoving(true)}>
            {t("remove")}
          </Button>
        </div>
      </Card>
      <RemoveWorkspaceDialog
        workspace={removing ? workspace : null}
        onOpenChange={setRemoving}
        onRemoved={() => navigate("/settings/workspaces")}
      />
    </div>
  )
}

/** `#/settings/workspaces/:id`: its name, its worktree policy, removing it from Daive. */
const WorkspaceSettingsTab = ({ params }: PageProps) => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("settings.workspace"),
      workspace: pageField.technical(params.id ?? null),
    },
  })
  const t = useT(WorkspacesWebMessages)
  const id = params.id ?? ""
  const workspaces = useAtomValue(workspacesAtom)
  const workspace = AsyncResult.isSuccess(workspaces)
    ? workspaces.value.find((one) => one.id === id)
    : undefined
  return (
    <SettingsFrame
      title={workspace?.name ?? t("settingsWorkspace")}
      current="/settings/workspaces"
      showTitle={false}
    >
      <div className="mb-2 flex flex-col gap-2">
        <Link
          to="/settings/workspaces"
          className="inline-flex w-fit items-center gap-1 rounded-sm text-small text-secondary hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
        >
          <ArrowLeft aria-hidden className="size-3.5" />
          {t("allWorkspaces")}
        </Link>
        {workspace === undefined ? null : (
          <div className="flex items-center gap-2.5">
            <WorkspaceIcon workspace={workspace} size={32} />
            <div className="flex min-w-0 flex-col">
              <h2 className="truncate text-title text-primary">{workspace.name}</h2>
              <p className="text-small text-secondary">{t("settingsWorkspace")}</p>
            </div>
          </div>
        )}
      </div>
      {AsyncResult.isInitial(workspaces) ? (
        <SkeletonText lines={4} />
      ) : workspace === undefined ? (
        <EmptyState
          icon={FolderGit2}
          size="section"
          title={t("notFoundTitle")}
          description={t("notFoundMessage")}
          primary={
            <Button variant="secondary" href={hrefOf("/settings/workspaces")}>
              {t("seeAll")}
            </Button>
          }
        />
      ) : (
        <Form key={workspace.id} workspace={workspace} />
      )}
    </SettingsFrame>
  )
}

export default WorkspaceSettingsTab
