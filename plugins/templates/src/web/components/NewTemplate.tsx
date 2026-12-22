import { type DraftFile, newDraftId } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Dialog, Field, Menu, Textarea } from "@daive/sdk/ui"
import { failureTextOf, navigate, useHost } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { ChevronDown, FilePlus2, LayoutTemplate, Plus, Sparkles } from "lucide-react"
import { type ReactNode, useState } from "react"
import { TemplatesMessages } from "../../messages.ts"
import { blankFiles, EXAMPLES, type ExampleId, exampleFiles } from "../../shared/examples.ts"
import { createDraftAtom, createWithClaudeAtom } from "../data/atoms.ts"
import { draftRoute } from "../routes.ts"

const freshId = () => newDraftId(Date.now(), Math.random())

/** What a new template starts from: nothing, an example, or a template of mine. */
export type Start = { readonly example: ExampleId } | { readonly from: string } | null

const filesOf = (start: Start): ReadonlyArray<DraftFile> =>
  start === null ? blankFiles() : "example" in start ? exampleFiles(start.example) : []

/** Makes a draft from `start` and opens its editor. */
export const useNewTemplate = (): ((start: Start) => Promise<void>) => {
  const host = useHost()
  const create = useAtomSet(createDraftAtom, { mode: "promiseExit" })
  return async (start) => {
    const exit = await create({
      payload: {
        id: freshId(),
        files: filesOf(start),
        from: start !== null && "from" in start ? start.from : null,
        origin:
          start === null
            ? null
            : "from" in start
              ? `template:${start.from}`
              : `example:${start.example}`,
      },
    })
    if (Exit.isSuccess(exit)) {
      navigate(draftRoute(exit.value.id))
      return
    }
    const body = failureTextOf(exit)
    host.toast({
      tone: "danger",
      title: TemplatesMessages.text("new.failed"),
      ...(body === null ? {} : { body }),
    })
  }
}

/** "New template": with Claude, blank, or from an example. */
export const NewTemplateMenu = ({
  onCreateWithClaude,
}: {
  readonly onCreateWithClaude: () => void
}) => {
  const t = useT(TemplatesMessages)
  const text = useText()
  const start = useNewTemplate()
  return (
    <Menu
      aria-label={t("new.menu")}
      align="end"
      width="wide"
      trigger={
        <Button variant="primary" icon={Plus} iconEnd={ChevronDown}>
          {t("new.menu")}
        </Button>
      }
      items={[
        {
          key: "claude",
          label: t("new.withClaude"),
          description: t("new.withClaudeHint"),
          icon: Sparkles,
          tint: "violet",
          onSelect: onCreateWithClaude,
        },
        {
          key: "blank",
          label: t("new.blank"),
          description: t("new.blankHint"),
          icon: FilePlus2,
          onSelect: () => void start(null),
        },
        { type: "separator", key: "examples" },
        ...EXAMPLES.map((one) => ({
          key: one.id,
          label: text(one.label),
          description: text(one.detail),
          icon: LayoutTemplate,
          onSelect: () => void start({ example: one.id }),
        })),
      ]}
    />
  )
}

/** "Create with Claude": what it should show, then a draft Claude writes beside its editor. */
export const CreateDialog = ({ onClose }: { readonly onClose: () => void }) => {
  const t = useT(TemplatesMessages)
  const create = useAtomSet(createWithClaudeAtom, { mode: "promiseExit" })
  // One draft, however often I ask again after a failure.
  const [id] = useState(freshId)
  const [words, setWords] = useState("")
  const [asked, setAsked] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  const missing = words.trim() === ""

  const submit = async () => {
    setAsked(true)
    if (missing || pending) return
    setPending(true)
    setFailure(null)
    const exit = await create({ payload: { id, words: words.trim() } })
    setPending(false)
    if (Exit.isSuccess(exit)) {
      onClose()
      navigate(draftRoute(exit.value.id, true))
      return
    }
    const text = failureTextOf(exit)
    setFailure(text === null ? null : <TextView text={text} />)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      dirty={words !== ""}
      tile={<Sparkles aria-hidden className="size-5 text-accent" />}
      title={t("create.title")}
      description={t("create.about")}
      footerStatus={
        failure === null ? null : (
          <span className="text-small text-danger" role="alert">
            {failure}
          </span>
        )
      }
      footer={
        <Button variant="primary" icon={Sparkles} pending={pending} onClick={() => void submit()}>
          {t("create.send")}
        </Button>
      }
    >
      <Field
        label={t("create.words")}
        help={t("create.wordsHelp")}
        error={asked && missing ? t("create.wordsMissing") : undefined}
      >
        {(ids) => (
          <Textarea
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={words}
            autosize={{ minRows: 4, maxRows: 12 }}
            placeholder={t("create.wordsPlaceholder")}
            invalid={asked && missing}
            onChange={(event) => setWords(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit()
            }}
          />
        )}
      </Field>
    </Dialog>
  )
}
