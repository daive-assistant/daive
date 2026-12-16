import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, Dialog, KindIcon, Select, SkeletonText, toast } from "@daive/sdk/ui"
import { failureTextOf, navigate } from "@daive/sdk/web"
import { RegistryContext, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FolderPlus, MessagesSquare, TriangleAlert } from "lucide-react"
import { useContext, useRef, useState } from "react"
import { preferencesAtom } from "../../settings/index.ts"
import { workspacesAtom } from "../../workspaces/index.ts"
import { createSessionAtom } from "../data/launch.ts"
import { composerTextAtom, sendToSessionAtom, setSessionOptionsAtom } from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"
import {
  launchOf,
  launchOptionsOf,
  launchWorkspaceOf,
  type SessionLaunch,
} from "../model/launchModel.ts"
import { SessionLaunchFields } from "./SessionLaunchFields.tsx"

/**
 * The form of the dialog, mounted while it is open: what I chose is forgotten once it closes.
 * It starts from the defaults of my settings, on the workspace asked.
 */
const NewSessionForm = ({
  workspace: asked,
  onDone,
}: {
  readonly workspace: string | null
  readonly onDone: () => void
}) => {
  const t = useT(SessionsWebMessages)
  const registry = useContext(RegistryContext)
  const workspaces = useAtomValue(workspacesAtom)
  const preferences = useAtomValue(preferencesAtom)
  const create = useAtomSet(createSessionAtom, { mode: "promiseExit" })
  const setOptions = useAtomSet(setSessionOptionsAtom, { mode: "promiseExit" })
  const send = useAtomSet(sendToSessionAtom, { mode: "promiseExit" })
  const known = AsyncResult.isSuccess(workspaces) ? workspaces.value : []
  const available = known.filter((one) => one.available)
  const [picked, setPicked] = useState<string | null>(null)
  const workspace = picked ?? launchWorkspaceOf(asked, known)
  const [edited, setEdited] = useState<SessionLaunch | null>(null)
  const launch =
    edited ?? launchOf(AsyncResult.isSuccess(preferences) ? preferences.value.sessions : null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<Text | null>(null)
  const body = useRef<HTMLFormElement | null>(null)

  const submit = async () => {
    if (workspace === null || pending) return
    setPending(true)
    const title = launch.title.trim()
    const made = await create({ payload: { workspace, ...(title === "" ? {} : { title }) } })
    if (Exit.isFailure(made)) {
      setPending(false)
      setError(failureTextOf(made))
      return
    }
    const session = made.value
    // Made: whatever fails next is told on its page, where the session is.
    const options = launchOptionsOf(launch, session)
    if (options !== null) {
      const set = await setOptions({ payload: { id: session.id, options } })
      if (Exit.isFailure(set)) toast({ title: t("launchOptionsFailed"), tone: "danger" })
    }
    const message = launch.message.trim()
    if (message !== "") {
      const sent = await send({ payload: { id: session.id, text: message } })
      if (Exit.isFailure(sent)) {
        // Never lost: it waits in the session's composer.
        registry.set(composerTextAtom(session.id), launch.message)
        toast({ title: t("launchMessageFailed"), tone: "danger" })
      }
    }
    setPending(false)
    onDone()
    navigate(`/sessions/${session.id}`)
  }

  const ready = workspace !== null
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onDone()
      }}
      size="lg"
      initialFocus={body}
      tile={<KindIcon icon={MessagesSquare} tint="violet" size={36} label={t("launchKind")} />}
      title={t("newSession")}
      description={t("launchDescription")}
      dirty={edited !== null}
      footerStatus={
        error === null ? undefined : (
          <span role="alert" className="text-small text-danger">
            <TextView text={error} />
          </span>
        )
      }
      footer={
        <>
          <Button variant="secondary" onClick={onDone}>
            {t("cancel")}
          </Button>
          <Button
            variant="primary"
            icon={MessagesSquare}
            pending={pending}
            disabledReason={ready ? undefined : t("launchPickWorkspace")}
            onClick={() => void submit()}
            shortcut="mod+enter"
            showShortcut
          >
            {pending ? t("launchCreating") : t("launchCreate")}
          </Button>
        </>
      }
    >
      <form
        ref={body}
        tabIndex={-1}
        className="flex flex-col gap-5 outline-hidden"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <section aria-label={t("launchWorkspace")} className="flex min-w-0 flex-col gap-1.5">
          <span className="text-body font-medium text-primary">{t("launchWorkspace")}</span>
          {!AsyncResult.isSuccess(workspaces) ? (
            <SkeletonText lines={1} />
          ) : available.length === 0 ? (
            <Banner tone="waiting" icon={TriangleAlert}>
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {t("launchNoWorkspace")}
                <Button
                  size="sm"
                  variant="link"
                  icon={FolderPlus}
                  onClick={() => {
                    onDone()
                    navigate("/workspaces?add=1")
                  }}
                >
                  {t("addWorkspace")}
                </Button>
              </span>
            </Banner>
          ) : (
            <Select<string>
              aria-label={t("launchWorkspace")}
              value={workspace}
              placeholder={t("launchPickWorkspace")}
              onChange={setPicked}
              options={available.map((one) => ({
                value: one.id,
                label: one.name,
                description: one.path,
              }))}
            />
          )}
        </section>
        <SessionLaunchFields workspace={workspace} value={launch} onChange={setEdited} />
      </form>
    </Dialog>
  )
}

/**
 * "New session": a conversation with Claude Code in the folder of a workspace I pick, with its
 * name, mode, model and effort, and maybe its first message; once made, its page opens.
 */
export const NewSessionDialog = ({
  open,
  onOpenChange,
  workspace,
}: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** The workspace it starts on, while it is available (the list's filter). */
  readonly workspace: string | null
}) => (open ? <NewSessionForm workspace={workspace} onDone={() => onOpenChange(false)} /> : null)
