import type { Workspace } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Dialog, Field, Select, toast } from "@daive/sdk/ui"
import { causeTextOf, workspacesAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Folder } from "lucide-react"
import { useState } from "react"
import { LinearMessages } from "../../messages.ts"
import { type Issue, type IssueDetail, printIssueFilter, repositoryOf } from "../../shared/index.ts"
import { saveFolderRuleAtom } from "../data/linear.ts"
import { useStart } from "./StartToast.tsx"
import { tellRefused } from "./useIssueWrites.tsx"

/**
 * Where a `Start` on an issue goes: the folder found (and the rule that chose it), else chosen when
 * it starts, else why nowhere; and `Change`: another folder only this time, or always for the
 * issue's project or team (a rule, a file of the project's `linear/folders/`). A folder without
 * `origin` cannot be a rule's: it offers only this time.
 */

/** The rule `field:value` as the filter language writes it (`project:"Exports"`). */
const ruleFilterOf = (field: "project" | "team", value: string): string =>
  printIssueFilter({ _tag: "Condition", field, op: "is", value, not: false })

/** The folder `Change` starts on: the one found, else the first linked, else the first there is. */
const firstOf = (detail: IssueDetail, available: ReadonlyArray<Workspace>): string | null => {
  const folder = detail.folder
  if (folder._tag === "Found") return folder.workspace
  if (folder._tag === "Pick") return folder.linked[0] ?? folder.options[0] ?? null
  return available[0]?.id ?? null
}

const FolderDialog = ({
  detail,
  available,
  onClose,
}: {
  readonly detail: IssueDetail
  readonly available: ReadonlyArray<Workspace>
  readonly onClose: () => void
}) => {
  const t = useT(LinearMessages)
  const issue: Issue = detail.item.issue
  const start = useStart()
  const save = useAtomSet(saveFolderRuleAtom, { mode: "promiseExit" })
  const [chosen, setChosen] = useState<string | null>(firstOf(detail, available))
  const [saving, setSaving] = useState(false)
  const workspace = available.find((one) => one.id === chosen) ?? null
  const repository = repositoryOf(workspace?.remote ?? null)

  const always = (filter: string) => {
    if (repository === null || saving) return
    setSaving(true)
    void save({ payload: { filter, repository } }).then((exit) => {
      setSaving(false)
      if (Exit.isFailure(exit)) {
        tellRefused(causeTextOf(exit.cause))
        return
      }
      toast({
        tone: "success",
        title: <TextView text={LinearMessages.text("issue.folder.saved", { filter })} />,
      })
      onClose()
    })
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      title={t("issue.folder.changeTitle", { key: issue.key })}
      footerStatus={
        workspace !== null && repository === null ? (
          <span className="text-small text-tertiary">{t("issue.folder.noOrigin")}</span>
        ) : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            disabled={workspace === null}
            onClick={() => {
              if (workspace === null) return
              onClose()
              start(issue, workspace.id)
            }}
          >
            {t("issue.folder.once")}
          </Button>
          {issue.project === null ? null : (
            <Button
              disabled={repository === null}
              pending={saving}
              onClick={() => always(ruleFilterOf("project", issue.project?.name ?? ""))}
            >
              {t("issue.folder.project", { project: issue.project.name })}
            </Button>
          )}
          <Button
            variant="primary"
            disabled={repository === null}
            pending={saving}
            onClick={() => always(ruleFilterOf("team", issue.team.key))}
          >
            {t("issue.folder.team", { team: issue.team.key })}
          </Button>
        </>
      }
    >
      <Field label={t("issue.folder.folder")}>
        {(ids) => (
          <Select
            id={ids.id}
            value={chosen}
            onChange={setChosen}
            options={available.map((one) => ({ value: one.id, label: one.name }))}
          />
        )}
      </Field>
    </Dialog>
  )
}

/** The folder of an issue's page: the one found and the rule that chose it, else why not. */
export const FolderRow = ({ detail }: { readonly detail: IssueDetail }) => {
  const t = useT(LinearMessages)
  const folder = detail.folder
  const workspaces = useAtomValue(workspacesAtom)
  const all = AsyncResult.isSuccess(workspaces) ? workspaces.value : []
  const nameOf = (id: string) => all.find((one) => one.id === id)?.name ?? id
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-secondary">
      <Folder className="size-3.5 shrink-0 text-tertiary" aria-hidden />
      {folder._tag === "Found" ? (
        t("issue.folder.found", { name: nameOf(folder.workspace) })
      ) : folder._tag === "Pick" && folder.options.length > 0 ? (
        t("issue.folder.pick")
      ) : folder._tag === "Nowhere" ? (
        <TextView text={folder.reason} />
      ) : (
        t("issue.folder.none")
      )}
      {detail.folderRule === null ? null : (
        <span className="text-tertiary">
          {t("issue.folder.rule", { filter: detail.folderRule })}
        </span>
      )}
    </p>
  )
}

/** `Change` of an issue's folder, and its dialog; nothing while no folder is open here. */
export const FolderChange = ({ detail }: { readonly detail: IssueDetail }) => {
  const t = useT(LinearMessages)
  const workspaces = useAtomValue(workspacesAtom)
  const available = AsyncResult.isSuccess(workspaces)
    ? workspaces.value.filter((one) => one.available)
    : []
  const [changing, setChanging] = useState(false)
  if (available.length === 0) return null
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setChanging(true)}>
        {t("issue.folder.change")}
      </Button>
      {changing ? (
        <FolderDialog detail={detail} available={available} onClose={() => setChanging(false)} />
      ) : null}
    </>
  )
}
