import type { RecipePreview, Workspace, WorktreeRecipe } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Banner,
  Button,
  EmptyState,
  FormSection,
  SkeletonText,
  Switch,
} from "@daive/sdk/ui"
import { loadableOf } from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { PackageOpen } from "lucide-react"
import { useState } from "react"
import { recipePreviewAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { gainOf, type RecipeRow, rowsOf, visibleRowsOf, withChoice } from "../model/recipeModel.ts"

const Row = ({
  row,
  onChange,
}: {
  readonly row: RecipeRow
  readonly onChange: (take: boolean) => void
}) => {
  const t = useT(WorkspacesWebMessages)
  return (
    <li className="flex min-w-0 items-center gap-3 py-1.5">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="truncate font-mono text-mono-sm text-primary">{row.name}</span>
          <span className="text-small text-secondary">
            {t("recipeCount", { files: row.files, folders: row.folders })}
          </span>
          {row.secret ? (
            <Badge tone="warning" variant="outline">
              {t("recipeSecret")}
            </Badge>
          ) : null}
        </div>
        {row.examples.length === 0 ? null : (
          <span
            className="truncate font-mono text-mono-sm text-tertiary"
            title={row.examples.join(", ")}
          >
            {row.examples.join(", ")}
          </span>
        )}
        {row.name === "settings.local.json" ? (
          <span className="text-small text-tertiary">{t("recipeSettingsLocalHelp")}</span>
        ) : null}
      </div>
      <Switch
        checked={row.taken}
        onChange={onChange}
        label={t("recipeBring", { name: row.name })}
        labelHidden
      />
    </li>
  )
}

const Reading = ({
  workspace,
  preview,
  recipe,
  onChange,
}: {
  readonly workspace: Workspace
  readonly preview: RecipePreview
  readonly recipe: WorktreeRecipe
  readonly onChange: (recipe: WorktreeRecipe) => void
}) => {
  const t = useT(WorkspacesWebMessages)
  const [showAll, setShowAll] = useState(false)
  const rows = rowsOf(preview, recipe)
  const { shown, hidden, more } = visibleRowsOf(rows, preview, showAll)
  const gain = gainOf(rows, preview)
  const lockfile = preview.lockfile
  const branch = workspace.defaultBranch
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label={t("recipeList")} className="flex flex-col divide-y divide-subtle">
        {shown.map((row) => (
          <Row
            key={row.name}
            row={row}
            onChange={(take) => onChange(withChoice(recipe, row.name, take))}
          />
        ))}
      </ul>
      {hidden + more === 0 ? null : (
        <div className="flex items-center gap-3 text-small text-secondary">
          <span>{t("recipeLeftAlone", { count: hidden + more })}</span>
          {hidden === 0 && !showAll ? null : (
            <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>
              {showAll ? t("recipeShowFewer") : t("recipeShowOthers")}
            </Button>
          )}
        </div>
      )}
      {rows.some((row) => row.secret && row.taken) ? (
        <p className="text-small text-tertiary">{t("recipeSecretHelp")}</p>
      ) : null}
      {preview.truncated ? <Banner tone="warning">{t("recipeTruncated")}</Banner> : null}
      {preview.noClone === null ? (
        <Banner tone="success">{t("recipeClones")}</Banner>
      ) : (
        <Banner tone="warning">
          <TextView text={preview.noClone} />
        </Banner>
      )}
      {lockfile === null || branch === null ? null : (
        <Banner tone={lockfile.same ? "success" : "warning"}>
          {lockfile.same
            ? t("recipeLockSame", { file: lockfile.file, branch })
            : t("recipeLockDiffers", { file: lockfile.file, branch })}
        </Banner>
      )}
      <p aria-live="polite" className="text-small text-primary">
        {t("recipeGets", gain)}
        {preview.last === null ? null : ` ${t("recipeLast", { ms: preview.last.readyInMs })}`}
      </p>
    </div>
  )
}

/**
 * What a new worktree gets, read from the workspace's main checkout: one switch per name git
 * ignores there. The recipe is a draft of the form (saved with it); the summary is counted here, at
 * each switch, without asking the server again. Loading, empty and error each have their words; a
 * failed read leaves the rest of the form usable.
 */
export const RecipeFields = ({
  workspace,
  recipe,
  onChange,
}: {
  readonly workspace: Workspace
  readonly recipe: WorktreeRecipe
  readonly onChange: (recipe: WorktreeRecipe) => void
}) => {
  const t = useT(WorkspacesWebMessages)
  const atom = recipePreviewAtom(workspace.id)
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const readAt = loadableOf(result)
  return (
    <FormSection
      id="recipe"
      title={t("recipeSection")}
      description={
        readAt._tag === "Ready"
          ? `${t("recipeDescription")} ${t("recipeReadAt", { at: readAt.value.readAt })}`
          : t("recipeDescription")
      }
      variant="card"
    >
      <AsyncContent
        state={readAt}
        skeleton={
          <div className="flex flex-col gap-2">
            <SkeletonText lines={3} />
            <span className="text-small text-secondary">{t("recipeReading")}</span>
          </div>
        }
        errorTitle={t("recipeReadFailed")}
        onRetry={refresh}
        isEmpty={(value) => value.groups.length === 0}
        empty={<EmptyState icon={PackageOpen} size="inline" title={t("recipeEmpty")} />}
      >
        {(value) => (
          <Reading workspace={workspace} preview={value} recipe={recipe} onChange={onChange} />
        )}
      </AsyncContent>
    </FormSection>
  )
}
