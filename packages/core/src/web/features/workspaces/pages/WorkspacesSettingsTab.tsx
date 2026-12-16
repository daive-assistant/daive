import { pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Card,
  Chip,
  EmptyState,
  MiddleTruncate,
  SkeletonRow,
} from "@daive/sdk/ui"
import { Link, loadableOf, navigate, usePageContext } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { FolderGit2, Plus } from "lucide-react"
import { SettingsFrame } from "../../settings/index.ts"
import { WorkspaceIcon } from "../components/WorkspaceIcon.tsx"
import { workspacesAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"

/** `#/settings/workspaces`: the workspaces of Daive; a row opens its settings. */
const WorkspacesSettingsTab = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("settings.workspaces") },
  })
  const t = useT(WorkspacesWebMessages)
  const workspaces = useAtomValue(workspacesAtom)
  const add = (
    <Button variant="primary" icon={Plus} onClick={() => navigate("/workspaces?add=1")}>
      {t("add")}
    </Button>
  )
  return (
    <SettingsFrame
      title={t("settingsTab")}
      description={t("settingsDescription")}
      // "Add" where a list's action is, top right, beside what the list is.
      actions={AsyncResult.isSuccess(workspaces) && workspaces.value.length > 0 ? add : undefined}
    >
      <AsyncContent
        state={loadableOf(workspaces)}
        skeleton={<SkeletonRow />}
        errorTitle={t("readFailed")}
        isEmpty={(all) => all.length === 0}
        empty={
          <EmptyState
            icon={FolderGit2}
            size="section"
            title={t("emptyTitle")}
            description={t("emptyDescription")}
            primary={add}
          />
        }
      >
        {(all) => (
          <div className="flex flex-col gap-3">
            <Card padding="none" className="overflow-x-auto">
              <table className="w-full text-left text-small">
                <caption className="sr-only">{t("settingsTable")}</caption>
                <thead className="border-b border-subtle text-caption text-tertiary">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium">
                      {t("columnName")}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium">
                      {t("columnPath")}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium">
                      {t("columnKind")}
                    </th>
                    <th scope="col" className="px-4 py-2 font-medium">
                      {t("columnState")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-subtle">
                  {all.map((workspace) => (
                    <tr key={workspace.id} className="relative transition-colors hover:bg-hover">
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-2">
                          <WorkspaceIcon workspace={workspace} size={20} />
                          <Link
                            to={`/settings/workspaces/${encodeURIComponent(workspace.id)}`}
                            className="text-body text-primary after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline focus-visible:outline-hidden"
                          >
                            {workspace.name}
                          </Link>
                        </span>
                      </td>
                      <td className="w-full max-w-0 px-4 py-2.5">
                        <MiddleTruncate
                          text={workspace.path}
                          className="text-mono-sm text-secondary"
                        />
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-secondary">
                        {workspace.kind === "git" ? t("kindGit") : t("kindFolder")}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {workspace.available ? (
                          <Chip dot="success">{t("available")}</Chip>
                        ) : (
                          <Chip tone="waiting">{t("unavailable")}</Chip>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        )}
      </AsyncContent>
    </SettingsFrame>
  )
}

export default WorkspacesSettingsTab
