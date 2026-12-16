import type { Preferences, WorktreePolicy } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Field, FormActionBar, Input } from "@daive/sdk/ui"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useEffect, useState } from "react"
import { setPreferencesAtom } from "../data/preferences.ts"
import { SettingsWebMessages } from "../messages.ts"
import { SAMPLE_NAME, worktreePolicyOf, worktreePreviewOf } from "../model/sessionDefaults.ts"

const same = (a: WorktreePolicy, b: WorktreePolicy) => a.root === b.root && a.branch === b.branch

/**
 * The worktree policy a new workspace takes: its folder and its branch template, with what a
 * session would get, saved with the bar under the form. A workspace keeps its own afterwards.
 */
export const WorktreeDefaults = ({ preferences }: { readonly preferences: Preferences }) => {
  const t = useT(SettingsWebMessages)
  const save = useAtomSet(setPreferencesAtom, { mode: "promiseExit" })
  const saved = preferences.worktrees
  const [typed, setTyped] = useState<WorktreePolicy>(saved)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  // Saved elsewhere (another tab): the fields follow while I have not changed them.
  const [base, setBase] = useState<WorktreePolicy>(saved)
  useEffect(() => {
    if (same(saved, base)) return
    if (same(typed, base)) setTyped(saved)
    setBase(saved)
  }, [saved, base, typed])
  const policy = worktreePolicyOf(typed)
  const dirty = policy === null || !same(policy, saved)
  const preview = worktreePreviewOf(policy ?? saved)
  const submit = async () => {
    if (policy === null) return
    setPending(true)
    const exit = await save({ payload: { patch: { worktrees: policy } } })
    setPending(false)
    setFailed(Exit.isFailure(exit))
    if (Exit.isSuccess(exit)) setTyped(policy)
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <div className="flex flex-col gap-5 rounded-xl border border-default bg-raised p-4 shadow-xs">
        <Field label={t("worktreesRoot")} help={t("worktreesRootHelp")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={typed.root}
              invalid={typed.root.trim() === ""}
              className="font-mono"
              spellCheck={false}
              onChange={(event) => setTyped({ ...typed, root: event.target.value })}
            />
          )}
        </Field>
        <Field label={t("worktreesBranch")} help={t("worktreesBranchHelp")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={typed.branch}
              invalid={typed.branch.trim() === ""}
              className="font-mono"
              spellCheck={false}
              onChange={(event) => setTyped({ ...typed, branch: event.target.value })}
            />
          )}
        </Field>
        <div
          aria-live="polite"
          className="flex flex-col gap-1 rounded-lg border border-subtle bg-sunken px-3 py-2.5"
        >
          <span className="text-caption text-tertiary">{t("worktreesPreview")}</span>
          <span className="text-small text-primary">
            {t("worktreesPreviewBranch", { name: SAMPLE_NAME, branch: preview.branch })}
          </span>
          <span className="truncate font-mono text-mono-sm text-secondary" title={preview.folder}>
            {t("worktreesPreviewFolder", { folder: preview.folder })}
          </span>
        </div>
      </div>
      {/* Only while what is typed is not saved (the selects above save as they change). */}
      <FormActionBar
        width="full"
        dirty={dirty}
        pending={pending}
        onSave={() => void submit()}
        onDiscard={() => {
          setTyped(saved)
          setFailed(false)
        }}
        disabledReason={policy === null ? t("worktreesIncomplete") : undefined}
        error={failed ? t("preferenceFailed") : undefined}
      />
    </form>
  )
}
