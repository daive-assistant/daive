import { type DraftFile, newDraftId } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Dialog, Field, Menu, SegmentedControl, Textarea } from "@daive/sdk/ui"
import { failureTextOf, navigate, useHost } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { ChevronDown, FilePlus2, FileText, LayoutTemplate, Plus, Sparkles } from "lucide-react"
import { type ReactNode, useState } from "react"
import { TemplatesMessages } from "../../messages.ts"
import {
  blankFiles,
  blankMarkdown,
  EXAMPLES,
  type ExampleId,
  exampleFiles,
} from "../../shared/examples.ts"
import { createDraftAtom, createWithClaudeAtom } from "../data/atoms.ts"
import { draftRoute } from "../routes.ts"

const freshId = () => newDraftId(Date.now(), Math.random())

/** What a new template starts from: nothing, an example, or a template of mine. */
export type Start =
  | { readonly blank: "view" | "markdown" }
  | { readonly example: ExampleId }
  | { readonly from: string }

const filesOf = (start: Start): ReadonlyArray<DraftFile> =>
  "blank" in start
    ? start.blank === "markdown"
      ? blankMarkdown()
      : blankFiles()
    : "example" in start
      ? exampleFiles(start.example)
      : []

/** Makes a draft from `start` and opens its editor. */
export const useNewTemplate = (): ((start: Start) => Promise<void>) => {
  const host = useHost()
  const create = useAtomSet(createDraftAtom, { mode: "promiseExit" })
  return async (start) => {
    const exit = await create({
      payload: {
        id: freshId(),
        files: filesOf(start),
        from: "from" in start ? start.from : null,
        origin:
          "blank" in start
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

/** "New template": with Claude, blank (a view or a text), or from an example. */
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
          key: "view",
          label: t("new.blankView"),
          description: t("new.blankViewHint"),
          icon: FilePlus2,
          onSelect: () => void start({ blank: "view" }),
        },
        {
          key: "markdown",
          label: t("new.blankMarkdown"),
          description: t("new.blankMarkdownHint"),
          icon: FileText,
          onSelect: () => void start({ blank: "markdown" }),
        },
        { type: "separator", key: "examples" },
        ...EXAMPLES.map((one) => ({
          key: one.id,
          label: text(one.label),
          description: text(one.detail),
          icon: one.id === "description" ? FileText : LayoutTemplate,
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
  const [kind, setKind] = useState<"view" | "markdown">("view")
  const markdown = kind === "markdown"
  const [asked, setAsked] = useState(false)
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)
  const missing = words.trim() === ""

  const submit = async () => {
    setAsked(true)
    if (missing || pending) return
    setPending(true)
    setFailure(null)
    const exit = await create({ payload: { id, words: words.trim(), markdown } })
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
      <div className="mb-4 flex flex-col gap-1.5">
        <SegmentedControl
          fill
          aria-label={t("create.kind")}
          value={kind}
          onChange={setKind}
          options={[
            { value: "view", label: t("create.view"), icon: LayoutTemplate },
            { value: "markdown", label: t("create.markdown"), icon: FileText },
          ]}
        />
        <p className="text-small text-secondary">
          {t(markdown ? "create.markdownHint" : "create.viewHint")}
        </p>
      </div>
      <Field
        label={t(markdown ? "create.wordsMarkdown" : "create.words")}
        help={t(markdown ? "create.wordsMarkdownHelp" : "create.wordsHelp")}
        error={asked && missing ? t("create.wordsMissing") : undefined}
      >
        {(ids) => (
          <Textarea
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={words}
            autosize={{ minRows: 4, maxRows: 12 }}
            placeholder={t(
              markdown ? "create.wordsMarkdownPlaceholder" : "create.wordsPlaceholder",
            )}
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
