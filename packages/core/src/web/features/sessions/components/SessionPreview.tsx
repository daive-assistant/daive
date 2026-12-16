import { useT } from "@daive/sdk/i18n/react"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import type { ReactNode } from "react"
import { noWorkspaceGitAtom, workspaceGitAtom, workspacesAtom } from "../../workspaces/index.ts"
import { SessionsWebMessages } from "../messages.ts"

const Code = ({ children }: { readonly children: ReactNode }) => (
  <code className="rounded-sm bg-sunken px-1 font-mono text-mono-sm text-primary">{children}</code>
)

/**
 * Where a new session will work and how it starts, live in the new session dialog: the folder of
 * its workspace, on the branch it has checked out now, and whether it starts at once with a
 * first message. The mode is said once, under its control: not here again.
 */
export const SessionPreview = ({
  workspace,
  startsNow,
}: {
  /** The workspace picked; nothing is said of the place before one is. */
  readonly workspace: string | null
  /** A first message is written: the session starts with it as soon as it is made. */
  readonly startsNow: boolean
}) => {
  const t = useT(SessionsWebMessages)
  const workspaces = useAtomValue(workspacesAtom)
  const known = AsyncResult.isSuccess(workspaces) ? workspaces.value : []
  const name =
    workspace === null ? null : (known.find((one) => one.id === workspace)?.name ?? workspace)
  // The branch the workspace's folder has now, for "on its branch main".
  const git = useAtomValue(workspace === null ? noWorkspaceGitAtom : workspaceGitAtom(workspace))
  const current = AsyncResult.isSuccess(git) ? (git.value.status?.branch ?? null) : null
  return (
    <div
      data-testid="session-place"
      className="flex flex-col gap-1 text-small text-pretty text-secondary"
    >
      {name === null ? null : (
        <p>
          {current === null ? (
            t("placeMain", { workspace: name })
          ) : (
            <>
              {t("placeMainOn", { workspace: name })}
              <Code>{current}</Code>
              {t("placeMainAfter")}
            </>
          )}
        </p>
      )}
      <p>{startsNow ? t("placeStartsNow") : t("placeStarts")}</p>
    </div>
  )
}
