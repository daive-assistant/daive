import type { RecipePreview, Workspace, WorktreeRecipe } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Badge,
  Banner,
  Button,
  EmptyState,
  Field,
  FormSection,
  IconButton,
  Input,
  SkeletonText,
  Switch,
} from "@daive/sdk/ui"
import { loadableOf } from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { PackageOpen, Plus, X } from "lucide-react"
import { type ReactNode, useState } from "react"
import { recipePreviewAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import {
  gainOf,
  type RecipeRow,
  rowsOf,
  visibleRowsOf,
  withChoice,
  withEnv,
  withPorts,
  withSetup,
  withSetupMinutes,
} from "../model/recipeModel.ts"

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
 * The command my shell runs in each new worktree that is mine, and when it is stopped; the one the
 * lockfile suggests, which is never run unless I take it and save.
 */
const SetupField = ({
  recipe,
  suggested,
  onChange,
  errorOf,
}: {
  readonly recipe: WorktreeRecipe
  readonly suggested: string | null
  readonly onChange: (recipe: WorktreeRecipe) => void
  readonly errorOf: (at: string) => ReactNode
}) => {
  const t = useT(WorkspacesWebMessages)
  const command = recipe.setup?.command ?? ""
  return (
    <Field
      label={t("recipeSetup")}
      help={t("recipeSetupHelp")}
      error={errorOf("recipe.setup.command") ?? errorOf("recipe.setup")}
    >
      {(ids) => (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              className="min-w-0 flex-1 font-mono"
              spellCheck={false}
              value={command}
              invalid={ids.invalid}
              onChange={(event) => onChange(withSetup(recipe, event.target.value))}
            />
            <span className="text-small text-secondary">{t("recipeSetupMinutes")}</span>
            <Input
              aria-label={t("recipeSetupMinutes")}
              type="number"
              inputMode="numeric"
              min={1}
              max={60}
              className="w-20"
              disabled={recipe.setup === null}
              value={recipe.setup?.timeoutMinutes ?? 10}
              onChange={(event) => onChange(withSetupMinutes(recipe, event.target.value))}
            />
            <span className="text-small text-secondary">{t("recipeSetupMinutesUnit")}</span>
          </div>
          {suggested === null || suggested === command ? null : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-mono-sm text-secondary">
                {t("recipeSetupSuggested", { command: suggested })}
              </span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onChange(withSetup(recipe, suggested))}
              >
                {t("recipeSetupUse")}
              </Button>
            </div>
          )}
        </div>
      )}
    </Field>
  )
}

/**
 * The ports each worktree holds, which Claude is told to use, the variables its processes get
 * beside `DAIVE_PORT` and its setup: fields of the form, usable whatever the preview of the
 * checkout says.
 */
const PortsAndEnv = ({
  recipe,
  suggested,
  onChange,
  errorOf,
}: {
  readonly recipe: WorktreeRecipe
  readonly suggested: string | null
  readonly onChange: (recipe: WorktreeRecipe) => void
  readonly errorOf: (at: string) => ReactNode
}) => {
  const t = useT(WorkspacesWebMessages)
  return (
    <div className="flex flex-col gap-4 border-t border-subtle pt-4">
      <Field label={t("recipePorts")} help={t("recipePortsHelp")} error={errorOf("recipe.ports")}>
        {(ids) => (
          <Input
            id={ids.id}
            aria-describedby={ids.describedBy}
            type="number"
            inputMode="numeric"
            min={0}
            max={10}
            className="w-24"
            value={recipe.ports}
            invalid={ids.invalid}
            onChange={(event) => onChange(withPorts(recipe, event.target.value))}
          />
        )}
      </Field>
      <Field label={t("recipeEnv")} help={`${t("recipeEnvHelp")} ${t("recipeEnvTemplates")}`}>
        {(ids) => (
          <div id={ids.id} aria-describedby={ids.describedBy} className="flex flex-col gap-2">
            {recipe.env.map((variable, index) => (
              <div key={index} className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={t("recipeEnvName")}
                    placeholder="PORT"
                    className="w-48 font-mono"
                    spellCheck={false}
                    value={variable.name}
                    invalid={errorOf(`recipe.env.${index}.name`) !== undefined}
                    onChange={(event) =>
                      onChange(withEnv(recipe, index, { ...variable, name: event.target.value }))
                    }
                  />
                  <span aria-hidden className="text-tertiary">
                    =
                  </span>
                  <Input
                    aria-label={t("recipeEnvValue")}
                    placeholder="{port}"
                    className="min-w-0 flex-1 font-mono"
                    spellCheck={false}
                    value={variable.value}
                    invalid={errorOf(`recipe.env.${index}.value`) !== undefined}
                    onChange={(event) =>
                      onChange(withEnv(recipe, index, { ...variable, value: event.target.value }))
                    }
                  />
                  <IconButton
                    icon={X}
                    size="sm"
                    label={t("recipeEnvRemove", { name: variable.name })}
                    onClick={() => onChange(withEnv(recipe, index, null))}
                  />
                </div>
                {[errorOf(`recipe.env.${index}.name`), errorOf(`recipe.env.${index}.value`)]
                  .filter((error) => error !== undefined)
                  .map((error, at) => (
                    <span key={at} className="text-small text-danger">
                      {error}
                    </span>
                  ))}
              </div>
            ))}
            {errorOf("recipe.env") === undefined ? null : (
              <span className="text-small text-danger">{errorOf("recipe.env")}</span>
            )}
            <div>
              <Button
                size="sm"
                variant="secondary"
                icon={Plus}
                onClick={() =>
                  onChange(withEnv(recipe, recipe.env.length, { name: "", value: "" }))
                }
              >
                {t("recipeEnvAdd")}
              </Button>
            </div>
          </div>
        )}
      </Field>
      <SetupField recipe={recipe} suggested={suggested} onChange={onChange} errorOf={errorOf} />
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
  errorOf = () => undefined,
}: {
  readonly workspace: Workspace
  readonly recipe: WorktreeRecipe
  readonly onChange: (recipe: WorktreeRecipe) => void
  /** What the server said of a field of the recipe (`recipe.env.0.name`), if anything. */
  readonly errorOf?: (at: string) => ReactNode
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
      <PortsAndEnv
        recipe={recipe}
        suggested={readAt._tag === "Ready" ? readAt.value.suggestedSetup : null}
        onChange={onChange}
        errorOf={errorOf}
      />
    </FormSection>
  )
}
