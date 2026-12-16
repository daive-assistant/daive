import { WorkspacesMessages } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  Dialog,
  Disclosure,
  Field,
  Input,
  type PathEntry,
  PathField,
  type PathVerdict,
} from "@daive/sdk/ui"
import { navigate } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { addWorkspaceAtom, listFoldersAtom, workspacesAtom } from "../data/workspaces.ts"
import { WorkspacesWebMessages } from "../messages.ts"
import { folderChoicesOf, folderNameOf, workspaceIdPreview } from "../model/workspacesModel.ts"
import { type Refusal, refusalOf } from "./refusal.tsx"

/**
 * "Add a workspace": a folder picked in the browser or typed, checked as I type; its name,
 * prefilled from the folder; its id, previewed under "Advanced". On success, the
 * workspace's page opens: it is the confirmation.
 */
export const AddWorkspaceDialog = ({
  open,
  onOpenChange,
}: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}) => {
  const t = useT(WorkspacesWebMessages)
  const listFolders = useAtomSet(listFoldersAtom, { mode: "promiseExit" })
  const add = useAtomSet(addWorkspaceAtom, { mode: "promiseExit" })
  const workspaces = useAtomValue(workspacesAtom)
  const known = AsyncResult.isSuccess(workspaces) ? workspaces.value : []
  const knownRef = useRef(known)
  knownRef.current = known

  const [path, setPath] = useState("")
  const [name, setName] = useState("")
  const [named, setNamed] = useState(false)
  const [pending, setPending] = useState(false)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  // The path the field refused (it does not exist, it is already a workspace): "Add" waits.
  const [refused, setRefused] = useState<string | null>(null)
  const onVerdict = useCallback((verdict: PathVerdict | null, typed: string) => {
    setRefused(verdict?.tone === "danger" ? typed : null)
  }, [])

  useEffect(() => {
    if (!open) return
    setPath("")
    setName("")
    setNamed(false)
    setRefusal(null)
    setRefused(null)
  }, [open])

  const browse = useCallback(
    async (dir: string): Promise<ReadonlyArray<PathEntry>> => {
      const exit = await listFolders({ payload: { path: dir } })
      if (Exit.isFailure(exit)) throw new Error("ListFolders refused")
      return folderChoicesOf(exit.value, knownRef.current).map(
        (choice): PathEntry => ({
          name: choice.name,
          path: choice.path,
          kind: choice.isRepository ? "git" : "dir",
          ...(choice.addedAs !== null
            ? {
                note: t("addedNote"),
                disabledReason: (
                  <TextView
                    text={WorkspacesMessages.text("alreadyAdded", { name: choice.addedAs })}
                  />
                ),
              }
            : choice.isRepository
              ? { note: t("repoNote") }
              : {}),
        }),
      )
    },
    [listFolders, t],
  )

  const validate = useCallback(
    async (typed: string): Promise<PathVerdict | null> => {
      const exit = await listFolders({ payload: { path: typed.trim() } })
      if (Exit.isFailure(exit)) {
        const found = refusalOf(exit)
        return found === null
          ? null
          : { tone: "danger", message: <TextView text={found.message} /> }
      }
      const already = knownRef.current.find((workspace) => workspace.path === exit.value.path)
      if (already !== undefined) {
        return {
          tone: "danger",
          message: (
            <TextView text={WorkspacesMessages.text("alreadyAdded", { name: already.name })} />
          ),
        }
      }
      return {
        tone: "info",
        message: exit.value.isRepository ? t("repoVerdict") : t("folderVerdict"),
      }
    },
    [listFolders, t],
  )

  const changePath = (next: string) => {
    setPath(next)
    setRefusal(null)
    if (!named) setName(folderNameOf(next))
  }

  const id = useMemo(
    () =>
      workspaceIdPreview(name.trim() || folderNameOf(path), new Set(known.map((one) => one.id))),
    [name, path, known],
  )

  const submit = async () => {
    if (pending || path.trim() === "") return
    setPending(true)
    const exit = await add({
      payload: { path: path.trim(), ...(name.trim() === "" ? {} : { name: name.trim() }) },
    })
    setPending(false)
    const found = refusalOf(exit)
    setRefusal(found)
    if (Exit.isSuccess(exit)) {
      onOpenChange(false)
      navigate(`/workspaces/${exit.value.id}`)
    }
  }

  const fieldError = (at: string): ReactNode => {
    const text = refusal?.fields.get(at)
    return text === undefined ? undefined : <TextView text={text} />
  }
  const general =
    refusal !== null && refusal.fields.size === 0 ? <TextView text={refusal.message} /> : null

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title={t("addTitle")}
      description={t("addDescription")}
      dirty={path.trim() !== "" && !pending}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{t("cancel")}</Button>
          <Button
            variant="primary"
            pending={pending}
            shortcut="Mod+Enter"
            disabledReason={
              path.trim() === "" ? t("chooseFolder") : refused === path ? t("fixFolder") : undefined
            }
            onClick={submit}
          >
            {t("addSubmit")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field label={t("folder")} error={fieldError("path")}>
          {(ids) => (
            <PathField
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={path}
              onChange={changePath}
              browse={browse}
              validate={validate}
              onVerdict={onVerdict}
              placeholder={t("folderPlaceholder")}
              invalid={refusal?.fields.has("path")}
              defaultOpen
            />
          )}
        </Field>
        <Field label={t("name")} help={t("nameHelp")} error={fieldError("name")}>
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={name}
              invalid={refusal?.fields.has("name")}
              onChange={(event) => {
                setName(event.target.value)
                setNamed(true)
                setRefusal(null)
              }}
            />
          )}
        </Field>
        <Disclosure title={t("advanced")}>
          <Field label={t("idLabel")} help={t("idHelp")}>
            {(ids) => (
              // Read-only, as text: what the workspace will be called in addresses.
              <code
                id={ids.id}
                aria-describedby={ids.describedBy}
                className="flex h-control-md items-center rounded-lg bg-sunken px-3 font-mono text-mono-sm text-primary ring-1 ring-subtle ring-inset"
              >
                {path.trim() === "" ? "—" : id}
              </code>
            )}
          </Field>
        </Disclosure>
        {general === null ? null : <Banner tone="danger">{general}</Banner>}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  )
}
