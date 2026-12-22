import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Check, Folder, X } from "lucide-react"
import {
  hintOfWorkspace,
  type Workspace,
  type WorkspaceHint,
  workspaceOfHint,
} from "../contracts/index.ts"
import { useT } from "../i18n/react.tsx"
import { CHIP_OFF, CHIP_ON } from "./BindingsEditor.tsx"
import { workspacesAtom } from "./core.ts"
import { SdkWebMessages } from "./messages.ts"

export interface WorkspacesFieldProps {
  /** The workspaces the action is restricted to; none: it works in every one. */
  readonly value: ReadonlyArray<WorkspaceHint>
  readonly onChange: (value: ReadonlyArray<WorkspaceHint>) => void
}

/**
 * The workspaces an action works in: all of them, or only those picked. One named by its file that
 * this machine does not have shows apart, to remove. `workspaces` is `null` while they are read.
 */
export const WorkspacesChoice = ({
  value,
  onChange,
  workspaces,
}: WorkspacesFieldProps & { readonly workspaces: ReadonlyArray<Workspace> | null }) => {
  const t = useT(SdkWebMessages)
  const known = workspaces ?? []
  const idOf = (hint: WorkspaceHint) => workspaceOfHint(hint, known)?.id ?? null
  const picked = new Set(value.map(idOf))
  const missing = workspaces === null ? [] : value.filter((hint) => idOf(hint) === null)
  const all = value.length === 0
  const names = value.map((hint) => hint.name).join(", ")
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-body font-medium text-primary">{t("workspaces.label")}</legend>
      <div className="flex flex-wrap items-center gap-1.5" aria-busy={workspaces === null}>
        <button
          type="button"
          aria-pressed={all}
          onClick={() => onChange([])}
          className={all ? CHIP_ON : CHIP_OFF}
        >
          {all ? <Check aria-hidden className="size-3.5" /> : null}
          {t("workspaces.all")}
        </button>
        {known.map((workspace) => {
          const on = picked.has(workspace.id)
          return (
            <button
              key={workspace.id}
              type="button"
              aria-pressed={on}
              title={workspace.path}
              onClick={() =>
                onChange(
                  on
                    ? value.filter((hint) => idOf(hint) !== workspace.id)
                    : [...value, hintOfWorkspace(workspace)],
                )
              }
              className={on ? CHIP_ON : CHIP_OFF}
            >
              {on ? (
                <Check aria-hidden className="size-3.5" />
              ) : (
                <Folder aria-hidden className="size-3.5 shrink-0 text-tertiary" />
              )}
              {workspace.name}
            </button>
          )
        })}
        {missing.map((hint) => (
          <button
            key={`${hint.repo ?? ""} ${hint.name}`}
            type="button"
            title={hint.repo ?? undefined}
            aria-label={t("workspaces.removeMissing", { name: hint.name })}
            onClick={() => onChange(value.filter((one) => one !== hint))}
            className={`${CHIP_OFF} text-waiting`}
          >
            {t("workspaces.missing", { name: hint.name })}
            <X aria-hidden className="size-3.5" />
          </button>
        ))}
      </div>
      <p className="text-small text-secondary">
        {all ? t("workspaces.allHelp") : t("workspaces.onlyHelp", { names })}
      </p>
    </fieldset>
  )
}

/** `WorkspacesChoice` on my workspaces: every editor of an action uses it. */
export const WorkspacesField = (props: WorkspacesFieldProps) => {
  const read = useAtomValue(workspacesAtom)
  return (
    <WorkspacesChoice {...props} workspaces={AsyncResult.isSuccess(read) ? read.value : null} />
  )
}
