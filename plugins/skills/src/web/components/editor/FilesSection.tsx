import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, CodeEditor, EditorBar, InlineNotice, Input } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { File, FileCode, FilePlus, Folder, Link2, Save } from "lucide-react"
import { useState } from "react"
import { SkillsMessages } from "../../../messages.ts"
import { SKILL_FILE, type SkillFile, type SkillPlace } from "../../../shared/skill.ts"
import { readSkillFileAtom, saveSkillFileAtom } from "../../data/atoms.ts"

/** A file opened in the editor: its text, and the digest a save names. */
interface Opened {
  readonly path: string
  readonly text: string
  readonly saved: string
  /** `null` for a file not written yet. */
  readonly base: string | null
}

const iconOf = (file: SkillFile) =>
  file.kind === "folder"
    ? Folder
    : file.kind === "link"
      ? Link2
      : file.path === SKILL_FILE
        ? FileCode
        : File

/** The files of a draft: its starting point's and what Claude wrote, moved with it on save. */
export const DraftFilesList = ({ files }: { readonly files: ReadonlyArray<SkillFile> }) => {
  const t = useT(SkillsMessages)
  return (
    <div className="flex flex-col gap-2" data-testid="draft-files">
      <ul className="flex flex-col gap-1 font-mono text-[12px] text-secondary">
        {files.map((file) => (
          <li
            key={file.path}
            className="flex items-center gap-2"
            style={{ paddingLeft: `${(file.path.split("/").length - 1) * 14}px` }}
          >
            {file.kind === "folder" ? (
              <Folder aria-hidden className="size-3.5 text-tertiary" />
            ) : file.path === SKILL_FILE ? (
              <FileCode aria-hidden className="size-3.5" />
            ) : (
              <File aria-hidden className="size-3.5" />
            )}
            {file.path.split("/").at(-1)}
          </li>
        ))}
      </ul>
      <p className="text-small text-tertiary">{t("draft.files")}</p>
    </div>
  )
}

/**
 * The supporting file of the skill in `folder` open in the editor, saved on its own. The page holds
 * it: what I type there outlives the section, and counts in what closing the tab would lose.
 */
export const useOpenedFile = (place: SkillPlace, folder: string) => {
  const read = useAtomSet(readSkillFileAtom, { mode: "promiseExit" })
  const save = useAtomSet(saveSkillFileAtom, { mode: "promiseExit" })
  const [opened, setOpened] = useState<Opened | null>(null)
  const [notice, setNotice] = useState<Text | null>(null)
  const [error, setError] = useState<Text | null>(null)
  const [adding, setAdding] = useState("")
  const [pending, setPending] = useState(false)

  const unsaved = opened !== null && opened.text !== opened.saved
  /** Another file never takes the place of one I did not save. */
  const kept = (): boolean => {
    if (!unsaved) return false
    setError(SkillsMessages.text("files.saveFirst", { path: opened.path }))
    return true
  }

  const open = async (path: string) => {
    if (kept()) return
    setError(null)
    setNotice(null)
    const exit = await read({ payload: { place, folder, path } })
    if (Exit.isFailure(exit)) {
      setError(failureTextOf(exit))
      return
    }
    const content = exit.value
    if (content._tag === "Text") {
      setOpened({ path, text: content.text, saved: content.text, base: content.digest })
    } else {
      setOpened(null)
      setNotice(
        content._tag === "Binary"
          ? SkillsMessages.text("files.binary", { path })
          : SkillsMessages.text("files.tooLarge", { path }),
      )
    }
  }

  const write = async () => {
    if (opened === null || pending) return
    setPending(true)
    const exit = await save({
      payload: { place, folder, path: opened.path, text: opened.text, base: opened.base },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setError(failureTextOf(exit))
      return
    }
    setError(null)
    // What I typed while it was written stays, to save next.
    setOpened((now) =>
      now?.path === opened.path ? { ...now, saved: opened.text, base: exit.value.digest } : now,
    )
  }

  const add = () => {
    const path = adding.trim()
    if (path === "" || kept()) return
    setError(null)
    setOpened({ path, text: "", saved: "", base: null })
    setAdding("")
  }

  return {
    opened,
    notice,
    error,
    pending,
    adding,
    setAdding,
    open,
    add,
    write,
    type: (text: string) => setOpened((now) => (now === null ? null : { ...now, text })),
    close: () => {
      setError(null)
      setOpened(null)
    },
    /** Something of it is not on disk. */
    unsaved,
  }
}

/** "Files": the supporting files, a text one opened (`useOpenedFile`) and saved on its own. */
export const FilesSection = ({
  file: { opened, notice, error, pending, adding, setAdding, open, add, write, type, close },
  files,
  more,
  writable,
}: {
  readonly file: ReturnType<typeof useOpenedFile>
  readonly files: ReadonlyArray<SkillFile>
  readonly more: number
  readonly writable: boolean
}) => {
  const t = useT(SkillsMessages)
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col">
        {files.map((file) => {
          const Icon = iconOf(file)
          const openable = file.kind === "file" && file.path !== SKILL_FILE
          return (
            <li key={file.path}>
              {openable ? (
                <button
                  type="button"
                  onClick={() => void open(file.path)}
                  aria-current={opened?.path === file.path || undefined}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left font-mono text-[12px] text-primary hover:bg-hover aria-[current]:bg-accent-soft"
                >
                  <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                  {file.path}
                </button>
              ) : (
                <span className="flex items-center gap-2 px-2 py-1 font-mono text-[12px] text-secondary">
                  <Icon aria-hidden className="size-3.5 shrink-0 text-tertiary" />
                  {file.path}
                  {file.linkTarget === null ? null : (
                    <span className="text-tertiary">→ {file.linkTarget}</span>
                  )}
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {more > 0 ? (
        <p className="text-small text-tertiary">{t("details.more", { count: more })}</p>
      ) : null}
      {notice === null ? null : (
        <p className="text-small text-secondary">
          <TextView text={notice} />
        </p>
      )}
      {error === null ? null : (
        <InlineNotice tone="danger">
          <TextView text={error} />
        </InlineNotice>
      )}
      {opened === null ? null : (
        <div className="flex flex-col gap-2">
          <CodeEditor
            aria-label={opened.path}
            value={opened.text}
            onChange={type}
            placeholders={[]}
            placeholderSyntax="dollar"
            minLines={8}
            header={<EditorBar file={opened.path} />}
          />
          {writable ? (
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                icon={Save}
                pending={pending}
                disabled={opened.text === opened.saved && opened.base !== null}
                onClick={() => void write()}
              >
                {t("files.save", { path: opened.path })}
              </Button>
              <Button variant="ghost" size="sm" onClick={close}>
                {t("files.close")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      {writable ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            add()
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <Input
            aria-label={t("files.addLabel")}
            className="max-w-xs font-mono"
            value={adding}
            placeholder="reference.md"
            onChange={(event) => setAdding(event.target.value)}
          />
          <Button type="submit" variant="ghost" size="sm" icon={FilePlus}>
            {t("files.add")}
          </Button>
        </form>
      ) : null}
    </div>
  )
}
