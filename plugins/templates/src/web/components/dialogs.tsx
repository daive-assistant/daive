import type { Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button, Dialog, Field, Input } from "@daive/sdk/ui"
import type { LucideIcon } from "lucide-react"
import { type ReactNode, useState } from "react"
import { TemplatesMessages } from "../../messages.ts"
import {
  FIXTURES_FOLDER,
  isTemplateName,
  isTemplatePath,
  MARKDOWN_FILE,
  TEMPLATE_FILE,
} from "../../shared/template.ts"

/** A dialog that asks for one word: what is wrong with it is under it, `onDo` says why it failed. */
const WordDialog = ({
  title,
  label,
  help,
  first,
  problemOf,
  doLabel,
  icon,
  onDo,
  onClose,
}: {
  readonly title: string
  readonly label: string
  readonly help: string
  readonly first: string
  readonly problemOf: (word: string) => string | null
  readonly doLabel: string
  readonly icon: LucideIcon
  readonly onDo: (word: string) => Promise<Text | null>
  readonly onClose: () => void
}) => {
  const [word, setWord] = useState(first)
  const [asked, setAsked] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  const problem = problemOf(word)
  const submit = async () => {
    setAsked(true)
    if (problem !== null || pending) return
    setPending(true)
    const failed = await onDo(word)
    setPending(false)
    if (failed === null) onClose()
    else setFailure(<TextView text={failed} />)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={title}
      footer={
        <Button variant="primary" icon={icon} pending={pending} onClick={() => void submit()}>
          {doLabel}
        </Button>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <Field
          label={label}
          help={help}
          error={problem !== null && (asked || word !== first) ? problem : (failure ?? undefined)}
        >
          {(ids) => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              className="font-mono"
              value={word}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setWord(event.target.value.trim())
                setFailure(null)
              }}
            />
          )}
        </Field>
      </form>
    </Dialog>
  )
}

interface Asked {
  readonly icon: LucideIcon
  readonly onDo: (word: string) => Promise<Text | null>
  readonly onClose: () => void
}

/** The first save of a draft: the name its folder keeps. */
export const SaveDialog = ({
  offered,
  taken,
  ...asked
}: Asked & { readonly offered: string; readonly taken: ReadonlySet<string> }) => {
  const t = useT(TemplatesMessages)
  return (
    <WordDialog
      {...asked}
      title={t("save.title")}
      label={t("save.name")}
      help={t("save.nameHelp")}
      doLabel={t("save.do")}
      first={offered}
      problemOf={(name) =>
        !isTemplateName(name)
          ? t("refused.name")
          : taken.has(name)
            ? t("refused.nameTaken", { name })
            : null
      }
    />
  )
}

/** A new file: code or a sample; of a Markdown template, a sample alone. */
export const AddFileDialog = ({
  taken,
  markdown,
  ...asked
}: Asked & { readonly taken: ReadonlyArray<string>; readonly markdown: boolean }) => {
  const t = useT(TemplatesMessages)
  return (
    <WordDialog
      {...asked}
      title={t("editor.addFileTitle")}
      label={t("editor.addFilePath")}
      help={t(markdown ? "editor.addSampleHelp" : "editor.addFileHelp")}
      doLabel={t("editor.addFileAdd")}
      first={markdown ? `${FIXTURES_FOLDER}/` : "src/"}
      problemOf={(path) =>
        taken.includes(path)
          ? t("editor.addFileTaken")
          : isTemplatePath(path) &&
              ![TEMPLATE_FILE, MARKDOWN_FILE].includes(path) &&
              (!markdown || path.startsWith(`${FIXTURES_FOLDER}/`))
            ? null
            : t(markdown ? "editor.addSampleBad" : "editor.addFileBad")
      }
    />
  )
}

/** "Keep as a sample": what the preview shows, under a name; one of the same name is replaced. */
export const KeepSampleDialog = ({
  offered,
  taken,
  ...asked
}: Asked & { readonly offered: string; readonly taken: ReadonlyArray<string> }) => {
  const t = useT(TemplatesMessages)
  return (
    <WordDialog
      {...asked}
      title={t("preview.keepTitle")}
      label={t("preview.keepName")}
      help={taken.includes(offered) ? t("preview.keepReplaces") : t("preview.keepHelp")}
      doLabel={t("preview.keepDo")}
      first={offered}
      problemOf={(name) => (isTemplateName(name) ? null : t("preview.keepBad"))}
    />
  )
}
